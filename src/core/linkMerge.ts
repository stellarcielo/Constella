// 線のまとめ表示(SPEC 7.3)。同じ 2 台の間の 2 本以上の線を、太い 1 本にして描く(YAML の links は変えない)。
// まとめる組と、まとめた線の端に出す IF 名の範囲(Gi0/1-4)、真ん中に出す本数(×4)を求める。
// キャンバスと SVG の書き出しで共有する。

/** まとめる組のキー(同じ 2 台の間なら同じ。向きは問わない)。自分自身へのリンクはまとめない */
export function mergeKey(a: string, b: string): string | undefined {
  if (a === b) return undefined;
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

/**
 * 同じ 2 台の間の線をまとめる。2 本以上あれば 1 つの組に、ほかは 1 本ずつの組にする。
 * 組の順は、組の最初の線の順(組の中の順も保つ)
 */
export function mergeLinkGroups<T>(
  items: readonly T[],
  ends: (item: T) => { a: string; b: string },
): T[][] {
  const groups = new Map<string, T[]>();
  const result: T[][] = [];
  for (const item of items) {
    const { a, b } = ends(item);
    const key = mergeKey(a, b);
    const group = key === undefined ? undefined : groups.get(key);
    if (group) {
      group.push(item);
      continue;
    }
    const created = [item];
    if (key !== undefined) groups.set(key, created);
    result.push(created);
  }
  return result;
}

/** 範囲の表記で、名前を並べる数。これより多ければ「ほか N」にする */
export const MERGE_RANGE_PARTS = 2;

/**
 * まとめた線の端に出す IF 名。最後の数字だけが違って続いている名前は範囲にする(Gi0/1-4)。
 * 続いていなければ並べ(Gi0/1, Gi0/3)、max を超えた分は「ほか N」(N は IF の数)にする。
 * names は表示する形(短い形か長い形)で渡す。同じ名前は 1 つにする
 */
export function ifRangeText(names: readonly string[], max = MERGE_RANGE_PARTS): string {
  // 最後の数字の前の部分ごとに、数字を集める(名前の出てきた順)
  const groups = new Map<string, { prefix: string; numbers: { value: number; text: string }[] }>();
  const plain: string[] = [];
  const order: (string | { prefix: string })[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    const m = /^(.*?)(\d+)$/.exec(name);
    if (!m) {
      plain.push(name);
      order.push(name);
      continue;
    }
    const [, prefix, digits] = m;
    let group = groups.get(prefix);
    if (!group) {
      group = { prefix, numbers: [] };
      groups.set(prefix, group);
      order.push({ prefix });
    }
    group.numbers.push({ value: Number(digits), text: digits });
  }
  const parts: { text: string; count: number }[] = [];
  for (const item of order) {
    if (typeof item === "string") {
      parts.push({ text: item, count: 1 });
      continue;
    }
    const { prefix, numbers } = groups.get(item.prefix) as {
      prefix: string;
      numbers: { value: number; text: string }[];
    };
    const sorted = [...numbers].sort((x, y) => x.value - y.value);
    let start = 0;
    for (let i = 1; i <= sorted.length; i++) {
      if (i < sorted.length && sorted[i].value === sorted[i - 1].value + 1) continue;
      const first = sorted[start];
      const last = sorted[i - 1];
      parts.push({
        text: i - 1 === start ? `${prefix}${first.text}` : `${prefix}${first.text}-${last.text}`,
        count: i - start,
      });
      start = i;
    }
  }
  if (parts.length <= max) return parts.map((p) => p.text).join(", ");
  const rest = parts.slice(max).reduce((sum, p) => sum + p.count, 0);
  return `${parts
    .slice(0, max)
    .map((p) => p.text)
    .join(", ")} ほか ${rest}`;
}

/**
 * まとめた線の真ん中に出す文字。すべての線が束ねてあれば(LAG)、束の名前を添える(Po1 ×2)。
 * bundles は線ごとの束の名前(束ねていなければ undefined)
 */
export function mergeBadge(bundles: readonly (string | undefined)[]): string {
  const count = `×${bundles.length}`;
  if (bundles.length === 0 || bundles.some((name) => name === undefined)) return count;
  const names = [...new Set(bundles as string[])];
  return `${names.join("・")} ${count}`;
}
