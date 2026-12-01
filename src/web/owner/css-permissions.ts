// Styles for the Permissions screen: grouped lists in the style of a settings
// app (one rounded group, rows split by hairlines), the AI helper's status tile
// and the "when does homectl ask" ladder. Colours are tokens, so light and dark
// share these rules.
export const PERMISSIONS_CSS = `
.section-lead { margin: -4px 0 12px; }

.grouped { list-style: none; margin: 8px 0 0; padding: 0; border: 1px solid var(--line);
  border-radius: var(--r); background: var(--surface); overflow: hidden; }
.grouped > li { display: flex; gap: 14px; align-items: flex-start; padding: 14px 16px; }
.grouped > li + li { border-top: 1px solid var(--line); }
.grouped-text { display: flex; flex-direction: column; gap: 3px; flex: 1 1 auto; min-width: 0;
  overflow-wrap: anywhere; }
.grouped > li > .badge { flex: none; margin-top: 1px; }

.ladder .dot { width: 10px; height: 10px; border-radius: 50%; margin-top: 7px; flex: none; }
.ladder .dot.good { background: var(--ok); }
.ladder .dot.info { background: var(--accent); }
.ladder .dot.warn { background: var(--warn); }
.ladder .dot.bad { background: var(--bad); }

.rule-row { flex-wrap: wrap; }
.rule-row .grouped-text { flex: 1 1 280px; }
.rule-side { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: flex-end; }
.rule-row details.why { margin-top: 4px; }

.status-tile { display: flex; gap: 14px; align-items: center; padding: 14px 16px; margin-top: 8px;
  border: 1px solid var(--line); border-radius: var(--r); background: var(--surface-2); }
.tile-icon { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; flex: none;
  background: var(--accent-soft); color: var(--accent-soft-ink); }
.tile-text { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.tile-title { font-weight: 650; }
.tile-sub { color: var(--ink-2); font-size: 13px; overflow-wrap: anywhere; }
.status-tile > .badge { flex: none; }

/* On a phone the tag moves under the text; the dot and the icon stay beside it. */
@media (max-width: 560px) {
  .ladder > li, .status-tile { display: grid; grid-template-columns: auto 1fr; column-gap: 14px; row-gap: 8px; }
  .ladder > li > .badge, .status-tile > .badge { grid-column: 2; justify-self: start; }
  .rule-side { justify-content: flex-start; }
}
`;
