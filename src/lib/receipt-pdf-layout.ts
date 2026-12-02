export type PositionedText = {str:string;transform:number[];width:number;height:number};

/** Reassemble text by baseline and horizontal order, including split table cells. */
export function receiptPageLines(items: PositionedText[]): string {
  const rows: {y:number;parts:PositionedText[]}[] = [];
  const sorted = items.filter(item => item.str.trim() && item.transform.length >= 6 &&
    Number.isFinite(item.transform[4]) && Number.isFinite(item.transform[5]))
    .sort((a,b)=>(b.transform[5] ?? 0)-(a.transform[5] ?? 0));
  for (const item of sorted) {
    const y = item.transform[5] ?? 0;
    const tolerance = Math.max(1.5, Math.min(3, Math.abs(item.height)*0.25));
    const last = rows[rows.length-1];
    if (last && Math.abs(last.y-y)<=tolerance) last.parts.push(item);
    else rows.push({y,parts:[item]});
  }
  return rows.map(row=>{
    row.parts.sort((a,b)=>(a.transform[4] ?? 0)-(b.transform[4] ?? 0));
    let line="", right:number|undefined;
    for (const part of row.parts) {
      const x=part.transform[4] ?? 0;
      const gap=right===undefined?0:x-right;
      const space=right!==undefined && gap>Math.max(0.7,Math.abs(part.height)*0.12);
      if (space && line && !/\s$/.test(line) && !/^\s/.test(part.str)) line+=" ";
      line+=part.str;
      right=Math.max(right??x,x+Math.abs(part.width));
    }
    return line.replace(/[\t\u00a0]+/g," ").replace(/ {2,}/g," ").trim();
  }).filter(Boolean).join("\n");
}
