// hint.js -- when the first-visit card may be shown. Pure, no DOM, so a test can drive it.
//
// The card is a note for a visitor who has done nothing yet. It is not shown while the help is open or while a sheet
// (the Atlas, Prescience or a dossier) is open: on a small phone the card sits at the top and would cover the sheet (#164).

const SHEETS = Object.freeze(["sheet-atlas", "sheet-presc", "sheet-dossier"]);

export function hintMayShow({ helpOpen, bodyClasses }) {
  if (helpOpen) return false;
  const classes = new Set(bodyClasses);
  return !SHEETS.some((c) => classes.has(c));
}
