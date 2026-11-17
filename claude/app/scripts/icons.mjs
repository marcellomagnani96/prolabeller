// Builds src/renderer/src/theme/icons.generated.json: for every icon family and variant, only the icons the app
// uses, keyed by meaning (see theme/icon-names.json). Run: node scripts/icons.mjs   (or: --find <word>)
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { getIconData } from "@iconify/utils";
const require = createRequire(import.meta.url);
const sets = Object.fromEntries(["lucide", "ph", "tabler", "heroicons", "material-symbols", "material-symbols-light"]
  .filter((p) => { try { require.resolve(`@iconify-json/${p}/icons.json`); return true; } catch { return false; } })
  .map((p) => [p, require(`@iconify-json/${p}/icons.json`)]));
if (process.argv[2] === "--find") {
  const w = process.argv[3];
  for (const [p, s] of Object.entries(sets)) console.log(p, Object.keys(s.icons).filter((n) => n.includes(w)).slice(0, 40).join(" "));
  process.exit(0);
}
const custom = JSON.parse(readFileSync(new URL("../src/renderer/src/theme/custom-icons.json", import.meta.url)));
const names = JSON.parse(readFileSync(new URL("../src/renderer/src/theme/icon-names.json", import.meta.url)));
// family -> variants: [variant id, iconify prefix, suffix]
const variants = {
  lucide: [["regular", "lucide", ""]],
  tabler: [["regular", "tabler", ""]],
  heroicons: [["regular", "heroicons", ""], ["fill", "heroicons", "-solid"]],
  phosphor: [["thin", "ph", "-thin"], ["light", "ph", "-light"], ["regular", "ph", ""], ["bold", "ph", "-bold"], ["fill", "ph", "-fill"], ["duotone", "ph", "-duotone"]],
  material: [["light", "material-symbols-light", "-outline"], ["regular", "material-symbols", "-outline"], ["fill", "material-symbols", ""]],
};
const out = {}; const missing = [];
for (const [fam, vs] of Object.entries(variants)) {
  out[fam] = {};
  for (const [v, prefix, suffix] of vs) {
    out[fam][v] = {};
    const set = sets[prefix];
    for (const [meaning, perFam] of Object.entries(names)) {
      let data = null;
      for (const c of perFam[fam]) {
        if (c.startsWith("custom:")) { const ci = custom[c.slice(7)]; data = { body: ci.body, width: ci.w, height: ci.h }; break; }
        data = getIconData(set, c + suffix) ?? (suffix === "-outline" ? null : null) ?? getIconData(set, c);
        if (data) break;
      }
      if (!data) { missing.push(`${fam}/${v}: ${meaning} (${perFam[fam].join(", ")})`); continue; }
      out[fam][v][meaning] = { body: data.body, w: data.width ?? set.width ?? 16, h: data.height ?? set.height ?? 16 };
    }
  }
}
writeFileSync(new URL("../src/renderer/src/theme/icons.generated.json", import.meta.url), JSON.stringify(out));
console.log(missing.length ? "MISSING:\n" + missing.join("\n") : "all icons found");
