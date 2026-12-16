/** `npm run dev:mock` — start mock OTO (port 4010) and GOWA (port 4020) for local UI work. */
import { createGowaMock, MOCK_GOWA_DEVICE, MOCK_GOWA_PASSWORD, MOCK_GOWA_USER } from './gowaMock.js';
import { createOtoMock, MOCK_OTO_REFRESH_TOKEN } from './otoMock.js';
import { createBrevoMock, MOCK_BREVO_KEY } from './brevoMock.js';

const oto = createOtoMock();
const gowa = createGowaMock();
const otoUrl = await oto.listen(Number(process.env.MOCK_OTO_PORT ?? 4010));
const brevo = createBrevoMock();
const brevoUrl = await brevo.listen(Number(process.env.MOCK_BREVO_PORT ?? 4030));
const gowaUrl = await gowa.listen(Number(process.env.MOCK_GOWA_PORT ?? 4020));

console.log(`Mock OTO   ${otoUrl}   refresh token: ${MOCK_OTO_REFRESH_TOKEN}`);
console.log(`Mock Brevo  ${brevoUrl}   api key: ${MOCK_BREVO_KEY}`);
console.log(`Mock GOWA  ${gowaUrl}   user ${MOCK_GOWA_USER} / ${MOCK_GOWA_PASSWORD}, device "${MOCK_GOWA_DEVICE}"`);
setInterval(() => {
  const last = gowa.state.sent.at(-1);
  if (last) process.stdout.write(`\rGOWA messages sent: ${gowa.state.sent.length} (last → ${last.phone})   `);
}, 5000).unref();
