import type { Kind } from "../content.ts";
import type { Build } from "../view.ts";
import { apart } from "./apart.ts";
import { cores } from "./cores.ts";
import { cover, end } from "./cover.ts";
import { film } from "./film.ts";
import { plan } from "./plan.ts";
import { road } from "./road.ts";
import { score } from "./score.ts";
import { theory } from "./theory.ts";

export const BUILD: Record<Kind, Build> = { cover, theory, road, score, apart, plan, cores, film, end };
