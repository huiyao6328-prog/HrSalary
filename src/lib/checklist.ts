export type Check = { p: "am" | "pm"; t: string };

/** 檢查表單文字 → 陣列：每行一項，行首 AM:／PM:（也接受 上班:／下班:），沒有前綴視為 am */
export function parseChecklist(text: string): Check[] {
  const out: Check[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(AM|PM|上班|下班)\s*[:：]\s*(.*)$/i);
    const body = (m ? m[2] : line).trim();
    if (!body) continue;
    out.push({ p: m && /^(PM|下班)$/i.test(m[1]) ? "pm" : "am", t: body });
  }
  return out;
}

export const checklistText = (c: Check[]) => c.map((x) => `${x.p === "am" ? "AM" : "PM"}: ${x.t}`).join("\n");
