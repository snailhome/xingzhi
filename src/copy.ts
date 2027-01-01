// 行止界面文案与名称归一（单一来源）

export const PLUGIN_NAME = "行止";
export const VIEW_SUBTITLE = "行止有度，动静不失其时。";
export const EMPTY_TODAY_TEXT = "今日行止，皆有其度。";
export const DONE_STATE_TEXT = "止于此，亦是分寸。";
export const PLUGIN_NAME_EN = "Xingzhi";
export const SLOGAN = "行有其时，止有其度，动静不失其时。";
export const SET_MOTTO = "行止有度。"; // 设置页头部短标
export const QUOTE = "时止则止，时行则行，动静不失其时。——《周易·艮卦》";
export const AUTHOR = "蜗牛🐌";



// 旧版默认标题与旧称：升级后统一回到「行止」
const LEGACY_VIEW_TITLES = new Set(["工作台", "知行工作台", "知行面板", "知行合一"]);

export function normalizeViewTitle(title: string | undefined): string {
  const v = (title || "").trim();
  return !v || LEGACY_VIEW_TITLES.has(v) ? PLUGIN_NAME : v;
}
