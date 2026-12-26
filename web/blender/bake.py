"""Puts the light of the hall into pictures and writes the files for the web."""

import json
import os
import time

import bpy
import numpy as np


def ready(o, size, margin):
    """A place in the picture for every face."""
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    if not o.data.uv_layers:
        o.data.uv_layers.new(name="uv")
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=margin / size, area_weight=0, correct_aspect=False)
        bpy.ops.object.mode_set(mode="OBJECT")


def shot(o, w, h, samples, passes):
    s = bpy.context.scene
    im = bpy.data.images.new("bake", w, h, float_buffer=True)
    im.colorspace_settings.name = "Linear Rec.709"
    for m in o.data.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage")
        n.name, n.image = "bake", im
        m.node_tree.nodes.active = n
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    s.cycles.samples = samples
    s.cycles.use_denoising = False
    bpy.ops.object.bake(type="DIFFUSE", pass_filter=passes, margin=6)
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    for m in o.data.materials:
        m.node_tree.nodes.remove(m.node_tree.nodes["bake"])
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1, :, :3]


def light(o, name, w, h, samples, out):
    """Colour and light apart: the light is noisy and smooth, the colour is neither."""
    start = time.time()
    np.save(f"{out}/{name}-color.npy", shot(o, w, h, 4, {"COLOR"}).astype(np.float16))
    a = shot(o, w, h, samples, {"DIRECT", "INDIRECT"})
    np.save(f"{out}/{name}-light.npy", a.astype(np.float16))
    print("BAKED", name, round(time.time() - start), "s, mean", round(float(a.mean()), 3), flush=True)


def tinted(o):
    """The flat colour of every material as a colour of its corners."""
    me = o.data
    c = me.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
    k = [m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value[:] for m in me.materials]
    for p in me.polygons:
        for i in p.loop_indices:
            c.data[i].color = k[p.material_index]


def run(objects, out, lit=True):
    from kit import gpu

    os.makedirs(out, exist_ok=True)
    gpu(64)
    for m in bpy.data.materials:
        m.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0
    bpy.context.view_layer.update()
    sizes = {"racks": (1024, 1024, 32), "floor": (4096, 2048, 24), "shell": (2048, 2048, 32), "upper": (1024, 1024, 24)}
    for name, (w, h, n) in sizes.items():
        ready(objects[name], w, 2.5)
        if lit:
            light(objects[name], name, w, h, n, out)
    for name in ("lamps", "glass"):
        tinted(objects[name])
    plain = bpy.data.materials.new("plain")
    for o in objects.values():
        o.data.materials.clear()
        o.data.materials.append(plain)
        o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
        o.data.polygons.foreach_set("use_smooth", [False] * len(o.data.polygons))
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out + "/hall.glb", export_format="GLB", use_selection=True, export_normals=False,
        export_materials="NONE", export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_yup=True, export_lights=False,
    )
    print("WROTE", json.dumps({n: os.path.getsize(out + "/" + n) for n in os.listdir(out)}))
