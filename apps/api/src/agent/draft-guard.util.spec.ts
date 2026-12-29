import { findUnfinishedText } from './draft-guard.util';

describe('findUnfinishedText', () => {
  it.each([
    'Ven y disfruta: [DETALLE DE LA PROMO].',
    'Te esperamos en [DIRECCIÓN Y HORARIO].',
    'tenemos una promoción. [DETALLES DE LA PROMO: confirmar] Vengan',
    'Combo por R$ __ na sexta',
    'Hi {{first_name}}, welcome',
    'Promo de sexta (confirmar combo, preço e horário)',
    'Doors open at [time]',
  ])('flags: %s', (t) => expect(findUnfinishedText(t)).toBeTruthy());

  it.each([
    '', 'Pan recién horneado y café calientico.', '[NEW] Our menu is live', 'Read [our guide](https://x.com)',
    'Follow @my__shop today', 'See https://x.com/a__b', 'Open 7am (weekends too)', 'Source [1]',
  ])('allows: %s', (t) => expect(findUnfinishedText(t)).toBeNull());
});
