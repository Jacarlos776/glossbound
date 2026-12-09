import type { RunSummary } from './db';

/** Why "New terms added" reads what it does; null when the number speaks for itself. */
export function miningNote(mining: RunSummary['mining']): string | null {
  if (mining === undefined) return null;
  if (mining === null) return 'Terms were already searched for in this chapter.';
  if (!mining.complete)
    return "The term check couldn't be read. It will run again next time you translate.";
  if (mining.candidates === 0) return 'Every likely term here is already in the glossary.';
  if (mining.kept === 0)
    return `Checked ${mining.candidates} candidates; none were names or terms.`;
  return null;
}
