// PDF only: Volunteer Sweep Segments page, printed right before the regional map (scripts/pdf.ts orders it).
import { renderSweepPage } from '../lib/sweeppage';
export const meta = { id: 'sweep', title: 'Volunteer Sweep Segments', print: true };
export function render() {
  const { css, body } = renderSweepPage();
  return '<style>' + css + '</style><div class="swpage vB">' + body + '</div>';
}
