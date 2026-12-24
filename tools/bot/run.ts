// Balance bot. There is nothing to play yet, so the report holds only its header.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const report = fileURLToPath(new URL('./report.csv', import.meta.url));
writeFileSync(report, 'player,sea\n');
console.log(`wrote ${report}`);
