// 单色平面线性图标（lucide 风格，stroke=currentColor）
// 图标路径以数据字符串保存，渲染时经 DOMParser 构建 SVG 节点（不写 innerHTML）

const INNER: Record<string, string> = {
  "square-check": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m8.5 12 2.5 2.5 5-5"/>',
  "calendar": '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  "chart": '<path d="M5 20v-6M12 20V4M19 20v-9"/>',
  "circle-check": '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5.5"/>',
  "plus": '<path d="M12 5v14M5 12h14"/>',
  "chevron-left": '<path d="m15 18-6-6 6-6"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  "locate": '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="1.5"/>',
  "copy": '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  "external-link": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  "sigma": '<path d="M18 7V4H6l6 8-6 8h12v-3"/>',
  "grid": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/>',
  "save": '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>',
  "list-checks": '<path d="m3 7 2 2 4-4"/><path d="m3 17 2 2 4-4"/><path d="M13 6h8M13 12h8M13 18h8"/>',
  "trash": '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2 2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6M14 11v6"/>',
  "rows": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M8 15h8"/>',
  "x": '<path d="M18 6 6 18M6 6l12 12"/>',
  "bulb": '<path d="M9 18h6M10 21.5h4"/><path d="M12 2.5a7 7 0 0 0-4 12.7c.7.55 1 1.4 1 2.3h6c0-.9.3-1.75 1-2.3a7 7 0 0 0-4-12.7z"/>',
  "refresh": '<path d="M21 12a9 9 0 1 1-2.8-6.5"/><path d="M21 3v5.5h-5.5"/>',
  "more-vertical": '<circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
  "help-circle": '<circle cx="12" cy="12" r="9"/><path d="M9.1 9.2a3 3 0 0 1 5.8 1c0 2-3 2.6-3 4.3"/><path d="M12 17.5h.01"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  // 品牌图标「艮 ☶」：上实爻、下两虚爻（山卦），与「时止则止」卦辞同源
  // 三条爻线撑满 24 框（y=2/12/22，含描边几乎触顶触底），使标记在与标题同高(1em)时墨迹高度即等于标题字号
  "gen": '<path d="M3 2h18M3 12h6.5M14.5 12h6.5M3 22h6.5M14.5 22h6.5" stroke-width="2.4"/>',
};

// Obsidian addIcon 版本（viewBox 0 0 100 100，实心矩形，ribbon 与视图页签用）：同为艮 ☶ 上实下两虚
export const BRAND_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100" fill="currentColor">' +
  '<rect x="12" y="16" width="76" height="14" rx="2"/>' +
  '<rect x="12" y="43" width="31" height="14" rx="2"/>' +
  '<rect x="57" y="43" width="31" height="14" rx="2"/>' +
  '<rect x="12" y="70" width="31" height="14" rx="2"/>' +
  '<rect x="57" y="70" width="31" height="14" rx="2"/>' +
  '</svg>';

const SVG_NS = "http://www.w3.org/2000/svg";

export function setIcon(el: HTMLElement, name: string): void {
  const inner = INNER[name];
  if (!inner) return;
  const doc = new DOMParser().parseFromString(
    '<svg xmlns="' + SVG_NS + '" class="zb-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>",
    "image/svg+xml",
  );
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== "svg") return;
  el.empty();
  el.appendChild(document.adoptNode(svg));
}
