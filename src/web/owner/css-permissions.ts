// Styles for the Permissions screen: grouped lists in the style of a settings
// app (one rounded group, rows split by hairlines), the AI helper's status tile
// and the "when does homectl ask" ladder. Colours are tokens, so light and dark
// share these rules.
export const PERMISSIONS_CSS = `
.section-lead { margin: -4px 0 12px; }
.permission-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
  align-items: stretch; gap: 14px; margin-bottom: 18px; }
.permission-controls > section { margin: 0; min-width: 0; }
.approval-mode { container-type: inline-size; }
.approval-mode fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
.approval-scale { position: relative; isolation: isolate; display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)); }
.approval-scale::before { content: ""; position: absolute; z-index: -1;
  inset-block-start: 20px; inset-inline: 16.6667%; border-block-start: 2px solid var(--line-strong); }
.approval-stop { display: grid; justify-items: center; align-content: start; gap: 7px;
  min-block-size: var(--touch); min-inline-size: 0; margin: 0; padding: 10px 6px;
  text-align: center; font-size: 13px; font-weight: 650; color: var(--ink-2);
  border-radius: var(--r); cursor: pointer; }
.approval-stop:hover { color: var(--ink); }
.approval-stop:has(input:checked) { color: var(--accent); }
.approval-stop:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; }
.approval-stop input { inline-size: 21px; block-size: 21px; margin: 0;
  accent-color: var(--accent); background: var(--surface); box-shadow: 0 0 0 4px var(--surface);
  border-radius: 50%; cursor: inherit; }
.approval-explanation { padding: 12px 14px; border-inline-start: 2px solid var(--accent);
  border-radius: 0 var(--r) var(--r) 0; background: var(--surface-2); margin-bottom: 10px; }
.helper-health { display: flex; flex-direction: column; gap: 8px; }
.health-status { display: flex; gap: 8px; align-items: baseline; margin: 0; font-size: 14px; }
.health-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--line-strong);
  transform: translateY(-1px); }
.health-status.good .health-dot { background: var(--ok); }
.health-status.warn .health-dot { background: var(--warn); }
.health-status.bad .health-dot { background: var(--bad); }
.health-status.bad { color: var(--bad); font-weight: 600; }
.health-bar { display: block; width: 100%; height: 8px; border-radius: var(--r-pill); overflow: hidden;
  background: var(--surface-2); }
.health-bar rect { stroke: var(--surface); stroke-width: 2px; vector-effect: non-scaling-stroke; }
.health-bar .good { fill: var(--ok); }
.health-bar .bad { fill: var(--bad); }
.health-bar .info { fill: var(--accent); }
.health-bar .warn { fill: var(--warn); }
.health-legend > .good::before { background: var(--ok); }
.health-legend > .bad::before { background: var(--bad); }
.health-legend > .info::before { background: var(--accent); }
.health-legend > .warn::before { background: var(--warn); }
.health-legend { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 14px;
  font-size: 13px; color: var(--ink-2); }
.health-legend > li { display: flex; align-items: center; gap: 6px; }
.health-legend > li::before { content: ""; width: 8px; height: 8px; border-radius: 2px; }
.health-legend strong { color: var(--ink); }
.helper-health > p.small { margin: 0; }
.approval-explanation p { margin: 3px 0 0; color: var(--ink-2); font-size: 14px; }
.approval-mode > p.small { margin: 0; }
@container (max-width: 330px) {
  .approval-scale { grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(var(--touch), auto); }
  .approval-scale::before { inset-block: calc(var(--touch) / 2);
    inset-inline: 20px auto; border-block-start: 0; border-inline-start: 2px solid var(--line-strong); }
  .approval-stop { grid-template-columns: auto minmax(0, 1fr); align-items: center;
    align-content: center; justify-items: start; text-align: start; gap: 12px; padding: 8px 10px; }
}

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
/* Who can do what: one row per assistant, its machines as chips, two short lines. */
.who-list > li { align-items: flex-start; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.chip { font-family: var(--mono); font-size: 12.5px; padding: 2px 9px; border-radius: var(--r-pill);
  background: var(--surface-2); border: 1px solid var(--line); color: var(--ink); }
.fact-lines { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 4px;
  font-size: 14px; color: var(--ink-2); }
.fact { position: relative; padding-left: 18px; }
.fact::before { content: ""; position: absolute; left: 2px; top: .5em; width: 8px; height: 8px; border-radius: 50%;
  background: var(--line-strong); }
.fact.allowed::before { background: var(--ok); }
.fact.asks::before { background: var(--accent); }
.fact.blocked::before { background: var(--bad); }

/* A card that is only a disclosure: the whole row is the button, chevron at the end. */
section.disclosure-card { padding: 0; }
.disclosure-card > details { margin: 0; }
.disclosure-card > details > summary { display: flex; width: 100%; justify-content: space-between; margin: 0;
  padding: 14px 22px; min-height: 56px; color: var(--ink); border-radius: var(--r); }
.disclosure-card > details > summary:focus-visible { outline-offset: -3px; }
.disclosure-card > details[open] > summary { border-bottom: 1px solid var(--line); border-radius: var(--r) var(--r) 0 0; }
.disclosure-card > details > :not(summary) { padding: 16px 22px 20px; }

@media (max-width: 560px) {
  .ladder > li, .status-tile { display: grid; grid-template-columns: auto 1fr; column-gap: 14px; row-gap: 8px; }
  .ladder > li > .badge, .status-tile > .badge { grid-column: 2; justify-self: start; }
  .rule-side { justify-content: flex-start; }
}
`;
