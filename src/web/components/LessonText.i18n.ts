import { defineMessages } from '../../shared/i18n/core';

/** Texts of hand diagrams in lesson figures (```tastatur with `rechts:` / `links:`). */
export const handFigureMsg = defineMessages({
  de: {
    rightHand: 'Rechte Hand',
    leftHand: 'Linke Hand',
    legend: 'Farben der Hände',
    fingerOn: 'Finger {finger} auf {note}',
    handKeys: '{hand}: {keys}.',
    keyboardHands: 'Tastatur. {hands}',
  },
  en: {
    rightHand: 'Right hand',
    leftHand: 'Left hand',
    legend: 'Colours of the hands',
    fingerOn: 'finger {finger} on {note}',
    handKeys: '{hand}: {keys}.',
    keyboardHands: 'Keyboard. {hands}',
  },
});
