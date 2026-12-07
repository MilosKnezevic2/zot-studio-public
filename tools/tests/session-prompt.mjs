// Lead, read only: model, effort and anything Studio added to a session's run, plus how much of the work went to
// tooling versus the visible design (CSS / templates). Usage: node session-prompt.mjs <file.jsonl>
import fs from 'fs';
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
let reasoningChars = 0, firstUser = null, readingKB = 0;
const writes = [];
for (const l of lines) {
  let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.type === 'meta') console.log('meta', JSON.stringify(o.meta));
  if (o.type !== 'message') continue;
  const m = o.message;
  if (m.role === 'user' && !firstUser) firstUser = (m.content || []).map(b => b.text || '').join(' ');
  if (m.meta && m.meta.readable_reasoning) reasoningChars += m.meta.readable_reasoning.length;
  for (const b of m.content || []) {
    if (m.role === 'assistant' && b.name) {
      let a = b.arguments; try { a = typeof a === 'string' ? JSON.parse(a) : a; } catch { /* raw */ }
      if ((b.name === 'write' || b.name === 'edit') && a && a.path) {
        const size = b.name === 'write' ? String(a.content || '').length : JSON.stringify(a.edits || a).length;
        writes.push({ path: String(a.path).replace(/^.*TestStudio\\/i, ''), size, name: b.name });
      }
    }
  }
}
console.log('first prompt:', JSON.stringify(firstUser));
console.log('readable reasoning saved (chars):', reasoningChars);
const cat = (p) => /\.css$/.test(p) ? 'css (look)' : /views\\|\.ejs$|\.html$/.test(p) ? 'templates (markup)' : /\.tmp\\|scripts\\|tests?\\|e2e|playwright|\.claude|hooks|DECISIONS|CLAUDE|a11y|pa11y/i.test(p) ? 'tooling, tests, checks' : /server\\|\.js$|\.mjs$/.test(p) ? 'app logic' : 'other';
const by = {};
for (const w of writes) { const c = cat(w.path); by[c] = by[c] || { n: 0, kb: 0 }; by[c].n++; by[c].kb += w.size / 1024; }
console.log('\nwhat the writing went into (files written or edited, KB of text):');
for (const [k, v] of Object.entries(by).sort((a, b) => b[1].kb - a[1].kb)) console.log(`  ${k.padEnd(24)} ${String(v.n).padStart(3)} steps ${v.kb.toFixed(0).padStart(5)} KB`);
console.log('\ncss writes:'); for (const w of writes.filter(w => /\.css$/.test(w.path))) console.log(`  ${w.name} ${w.path} ${(w.size / 1024).toFixed(1)} KB`);
