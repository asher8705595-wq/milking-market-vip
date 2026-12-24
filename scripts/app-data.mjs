// מוציא מ-index.html את הנתונים שמתעדכנים (חדשות, חוזים, סקירה, עסקאות הבוט) לקובץ app.json, כדי שהאפליקציה תקבל אותם בלי פרסום מחדש.
import { readFileSync, writeFileSync } from 'node:fs';
const D = JSON.parse(readFileSync('index.html', 'utf8').match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)[1]);
const o = {};
for (const k of ['updated', 'asOf', 'futures', 'pending', 'news', 'week', 'earnings', 'spark']) o[k] = D[k];
o.positions = D.positions.filter(p => p.src === 'bot');
writeFileSync(process.argv[2], JSON.stringify(o, null, 1));
