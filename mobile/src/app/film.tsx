import { useMemo } from "react";
import { router } from "expo-router";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Film } from "@/components/film";
import { Icon, line, Press, Txt } from "@/components/ui";
import { useField } from "@/lib/context";
import { filmOf } from "@/lib/model";

/** Laying, cutting and the finished garment in 3D. */
export default function FilmPage() {
  const { sheet, view, c, dark } = useField();
  const safe = useSafeAreaInsets();
  const id = view.marker.marker_id;
  // News about the progress must not start the film again.
  const film = useMemo(() => filmOf(sheet, id), [sheet.placements, id]);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: safe.top + 6 }}>
      <Press
        label="Về sơ đồ"
        style={{ ...line, gap: 4, alignSelf: "flex-start", paddingRight: 14 }}
        onPress={() => router.navigate("/board")}
      >
        <Icon name="chevron-back" color={c.accent} />
        <Txt tone={c.accent} weight="600">
          Sơ đồ {id}
        </Txt>
      </Press>
      <View style={{ flex: 1 }}>
        <Film film={film} dark={dark} />
      </View>
    </View>
  );
}
