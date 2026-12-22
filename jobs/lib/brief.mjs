/* Shortens a job description to the parts that decide fit, so Claude reads less. */

const NEEDS = /require|qualif|(you|should|must) have|you (will )?bring|about you|who you are|looking for|good fit|you need|must-have/i;
const USEFUL = /require|qualif|you have|you bring|about you|who you are|looking for|must have|what you|need|experience|skills|responsib|the role|day to day|you will|you'll|nice to have|preferred/i;
const FILLER = /equal opportunity|accommodation|benefits|perks|why (join|work)|our (values|mission|story|culture)|about (?!(the (role|job|position|opportunity|work)|you|this)\b)|privacy|e-verify|disclaimer|diversity|401\(?k|medical, dental|what we offer|compensation/i;

export function brief(text, limit = 1800) {
  const blocks = [];
  let block = { head: '', lines: [] };
  for (const line of String(text || '').split('\n').map(l => l.trim()).filter(Boolean)) {
    const heading = line.length < 70 && !/^[-•*]/.test(line) && !/[.;,]$/.test(line);
    if (heading) { if (block.lines.length) blocks.push(block); block = { head: line, lines: [] }; } else block.lines.push(line);
  }
  if (block.lines.length) blocks.push(block);
  const score = b => (FILLER.test(b.head) ? -2 : 0) + (NEEDS.test(b.head) ? 5 : USEFUL.test(b.head) ? 3 : 0);
  const chosen = blocks.map((b, i) => ({ b, i, s: score(b) })).filter(x => x.b.lines.join('').length > 20).filter(x => x.s > -1).sort((x, y) => y.s - x.s || x.i - y.i);
  const out = [];
  let left = limit;
  for (const { b, i } of chosen) {
    const t = [b.head, ...b.lines].filter(Boolean).join('\n');
    if (left < 120) break;
    out.push([i, t.length > left ? t.slice(0, left).replace(/\s\S*$/, '') + ' …' : t]);
    left -= t.length;
  }
  return out.sort((a, b) => a[0] - b[0]).map(x => x[1]).join('\n');
}
