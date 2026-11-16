import icons from "./icons.generated.json";
import { ICON_VARIANTS } from "./theme";
import { useTheme } from "./ThemeContext";

type IconData = { body: string; w: number; h: number };
const ICONS = icons as unknown as Record<string, Record<string, Record<string, IconData>>>;
export type IconName = keyof (typeof icons)["lucide"]["regular"];

/** An icon chosen by meaning; the family and weight come from the theme. Decorative: the button text says it. */
export function Icon({ name }: { name: IconName }) {
  const { theme } = useTheme();
  const fam = ICONS[theme.iconFamily];
  const variant = fam[theme.iconVariant] ? theme.iconVariant : Object.keys(fam)[0];
  const data = fam[variant][name];
  if (!data) return null;
  const stroke = ICON_VARIANTS[theme.iconFamily].find((v) => v.id === variant)?.stroke;
  return (
    <svg className={`ico${stroke ? " stroke" : ""}`} viewBox={`0 0 ${data.w} ${data.h}`} aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: data.body }} />
  );
}
