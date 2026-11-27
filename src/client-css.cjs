// Client styles for dsh-handoff-pack.
//
// The panel deliberately borrows the palette of the page it generates
// (render.js), so the preview and the artifact read as the same document.
//
// House rules this file follows: four/eight-point spacing only (4/8/12/16/24/32/48,
// named as tokens), flat near-white surfaces instead of gradients, no emoji, an
// explicit font stack, and the six base colours declared before any rule uses
// them. Unconfirmed is red — #b3261e — everywhere it appears.
//
// The colour tokens are scoped to .hp-root rather than :root so a plugin panel
// never repaints the host application.

module.exports = [
  // --- tokens -------------------------------------------------------------
  '.hp-root{',
  '--hp-bg:#f6f6f4;--hp-surface:#ffffff;--hp-border:#e0e0da;--hp-text:#17171b;--hp-muted:#66666e;',
  '--hp-accent:#1f5c4d;--hp-danger:#b3261e;',
  '--hp-accent-soft:#e6efec;--hp-danger-soft:#fbeeed;--hp-danger-border:#e7b7b2;',
  '--hp-mock:#6a5a2c;--hp-mock-soft:#f6f2e5;',
  '--hp-s1:4px;--hp-s2:8px;--hp-s3:12px;--hp-s4:16px;--hp-s5:24px;--hp-s6:32px;--hp-s7:48px;',
  '--hp-radius:8px;',
  '--hp-font:"Segoe UI Variable Text","Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,-apple-system,sans-serif;',
  '--hp-mono:"Cascadia Mono","JetBrains Mono","SFMono-Regular",Consolas,"Liberation Mono",monospace;',
  '}',

  // --- shell --------------------------------------------------------------
  '.hp-root,.hp-root *,.hp-root *::before,.hp-root *::after{box-sizing:border-box}',
  '.hp-root{display:flex;flex-direction:column;gap:var(--hp-s4);height:100%;overflow:auto;',
  'padding:var(--hp-s4);background:var(--hp-bg);color:var(--hp-text);',
  'font-family:var(--hp-font);font-size:13px;line-height:1.55;-webkit-font-smoothing:antialiased}',

  // --- head ---------------------------------------------------------------
  '.hp-head{display:flex;align-items:baseline;gap:var(--hp-s3);flex-wrap:wrap}',
  '.hp-title{font-size:15px;font-weight:500;letter-spacing:-.01em}',
  '.hp-sub{color:var(--hp-muted);font-size:12px}',
  '.hp-spacer{flex:1}',

  // --- counts -------------------------------------------------------------
  '.hp-bar{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--hp-s2)}',
  '.hp-cell{display:flex;flex-direction:column;gap:var(--hp-s1);padding:var(--hp-s3) var(--hp-s4);',
  'background:var(--hp-surface);border:1px solid var(--hp-border);border-radius:var(--hp-radius)}',
  '.hp-cell b{font-family:var(--hp-mono);font-variant-numeric:tabular-nums;font-size:24px;font-weight:500;line-height:1.1}',
  '.hp-cell span{color:var(--hp-muted);font-size:11px;letter-spacing:.06em;text-transform:uppercase}',
  '.hp-cell--real b{color:var(--hp-accent)}',
  '.hp-cell--mock b{color:var(--hp-mock)}',
  '.hp-cell--bad b{color:var(--hp-danger)}',

  // --- actions ------------------------------------------------------------
  '.hp-actions{display:flex;align-items:center;gap:var(--hp-s3);flex-wrap:wrap}',
  '.hp-btn{appearance:none;font-family:var(--hp-font);font-size:12px;line-height:1.4;',
  'padding:var(--hp-s2) var(--hp-s3);border-radius:var(--hp-radius);cursor:pointer;',
  'border:1px solid var(--hp-border);background:var(--hp-surface);color:var(--hp-text);',
  'transition:border-color .12s ease,color .12s ease}',
  '.hp-btn:hover:not(:disabled){border-color:var(--hp-accent);color:var(--hp-accent)}',
  '.hp-btn:disabled{opacity:.45;cursor:default}',
  '.hp-btn:focus-visible,.hp-link:focus-visible{outline:2px solid var(--hp-accent);outline-offset:2px}',
  '.hp-link{color:var(--hp-accent);text-decoration:underline;text-underline-offset:2px;font-size:12px}',
  '.hp-link:hover{color:var(--hp-text)}',

  // --- meta ---------------------------------------------------------------
  '.hp-meta{display:grid;grid-template-columns:auto 1fr;gap:var(--hp-s1) var(--hp-s3);margin:0;font-size:12px}',
  '.hp-meta dt{color:var(--hp-muted);white-space:nowrap}',
  '.hp-meta dd{margin:0;overflow-wrap:anywhere}',
  '.hp-mono{font-family:var(--hp-mono);font-size:12px}',

  // --- messages -----------------------------------------------------------
  '.hp-err{padding:var(--hp-s2) var(--hp-s3);border-radius:var(--hp-radius);',
  'border:1px solid var(--hp-danger-border);background:var(--hp-danger-soft);color:var(--hp-danger);font-size:12px}',
  '.hp-msg{color:var(--hp-muted);font-size:12px;overflow-wrap:anywhere}',
  '.hp-msg--bad{color:var(--hp-danger)}',

  // --- empty / summary ----------------------------------------------------
  '.hp-empty{padding:var(--hp-s4);border:1px dashed var(--hp-border);border-radius:var(--hp-radius);',
  'background:var(--hp-surface);color:var(--hp-muted);font-size:12px;line-height:1.65}',
  '.hp-empty p{margin:0 0 var(--hp-s2)}',
  '.hp-empty p:last-child{margin-bottom:0}',
  '.hp-empty b{color:var(--hp-text);font-weight:500}',
  '.hp-empty code{padding:1px var(--hp-s1);border-radius:4px;background:var(--hp-bg);',
  'color:var(--hp-text);font-family:var(--hp-mono);font-size:11px}',
  '.hp-summary{display:flex;align-items:baseline;gap:var(--hp-s3);flex-wrap:wrap}',
  '.hp-summary strong{font-weight:500;font-size:13px}',
  '.hp-tag{display:inline-flex;align-items:center;gap:var(--hp-s1);padding:1px var(--hp-s2);',
  'border-radius:999px;border:1px solid var(--hp-border);color:var(--hp-muted);font-size:11px;white-space:nowrap}',
  '.hp-tag--bad{border-color:var(--hp-danger-border);background:var(--hp-danger-soft);color:var(--hp-danger)}',

  // --- history ------------------------------------------------------------
  '.hp-hist{display:flex;gap:var(--hp-s2);flex-wrap:wrap}',
  '.hp-hist a{padding:var(--hp-s1) var(--hp-s2);border:1px solid var(--hp-border);border-radius:var(--hp-radius);',
  'background:var(--hp-surface);color:var(--hp-muted);font-family:var(--hp-mono);font-size:11px;text-decoration:none}',
  '.hp-hist a:hover{border-color:var(--hp-accent);color:var(--hp-accent)}',

  // --- narrow -------------------------------------------------------------
  '@media (max-width:560px){.hp-bar{grid-template-columns:repeat(2,minmax(0,1fr))}}',
].join('')
