/**
 * Audio theme generator for weird, abstract audio-themed usernames
 * and synchronized party room codes.
 */

const AUDIO_PREFIXES = [
  'Bitcrushed',
  'Fuzz',
  'Subharmonic',
  'Tape',
  'Resonance',
  'Acid',
  'Nyquist',
  'Feedback',
  'Granular',
  'Aliasing',
  'Detuned',
  'Comb',
  'Phase',
  'Transient',
  'Harmonic',
  'Wavetable',
  'Dither',
  'Spectral',
  'Foldback',
  'Formant',
  'Pink Noise',
  'Chorus',
  'LFO',
  'Sidechain',
  'Lowpass',
  'Highpass',
  'Sawtooth',
  'SampleRate',
  'Stereo',
  'Overdrive',
  'RingMod',
  'Biquad',
  'Distortion',
  'Limiter',
  'Phasing',
  'Squarewave',
  'Clipping',
  'DC Offset',
  'Analog',
  'Thermal',
];

const AUDIO_NOUNS = [
  'Oscillator',
  'Vacuum',
  'Saturator',
  'Glitch',
  'RingMod',
  'Phantom',
  'Loop',
  'Wraith',
  'Overdrive',
  'Spectre',
  'Modulator',
  'Sine',
  'Entity',
  'Priest',
  'Inverter',
  'Smear',
  'Exciter',
  'Lich',
  'Freezer',
  'Demon',
  'Widener',
  'Mutant',
  'Shaman',
  'Vampire',
  'Poltergeist',
  'Beast',
  'Reaper',
  'Berserker',
  'Eater',
  'Void',
  'Cult',
  'Crusher',
  'Decay',
  'VCA',
  'Filter',
  'Resonator',
  'Artifact',
  'Transducer',
  'Matrix',
];

const AUDIO_SUFFIXES = [
  '',
  '',
  '',
  '',
  '808',
  '303',
  '909',
  '404',
  '99',
  '01',
  '7',
  '88',
  '42',
  '0',
  'X',
  '77',
  '11',
  '13',
  '505',
  '6',
  '12',
  '9',
  '24',
  '66',
  '32',
  'Mk2',
  'Hz',
  'dB',
];

const CURATED_USERNAMES = [
  'Bitcrushed Oscillator',
  'Fuzz Vacuum',
  'Subharmonic 808',
  'Tape Saturator 99',
  'Resonance Glitch',
  'Acid RingMod 404',
  'Nyquist Phantom 7',
  'Feedback Loop 01',
  'Aliasing Spectre 303',
  'Foldback Demon 909',
  'Stereo Widener X',
  'Pink Noise Priest',
  'Wavetable Ghost 32',
  'Detuned Sine 88',
  'LFO Poltergeist',
  'Transient Smear 0',
  'Distortion Entity',
  'Limiter Eater 8',
  'Biquad Filter 00',
  'Squarewave Cult',
  'Granular Wraith 13',
  'Clipping Spirit 77',
  'Tape Flutter 505',
  'Sidechain Beast 07',
  'Comb Filter Ghoul',
  'SampleRate Crusher',
];

const CURATED_ROOM_CODES = [
  'FUZZ-VACUUM',
  'BITCRUSH-99',
  'RINGMOD-404',
  'SUB-808',
  'SINE-303',
  'NYQUIST-7',
  'ACID-909',
  'TAPE-SAT-99',
  'REVERB-6',
  'COMB-FILTER',
  'PHASE-VOID',
  'GRANULAR-1',
  'DITHER-88',
  'WAVETABLE-X',
  'FLUTTER-505',
  'FOLDBACK-77',
  'LFO-SQUARE',
  'TRANSIENT-9',
  'LIMITER-808',
  'VCA-GLITCH',
  'OSCILLATOR-01',
  'SPECTRAL-42',
  'DISTORT-303',
  'EQUALIZER-8',
];

export function generateAbstractAudioUsername(): string {
  // 35% chance to pick from high-profile curated list
  if (Math.random() < 0.35) {
    return CURATED_USERNAMES[Math.floor(Math.random() * CURATED_USERNAMES.length)];
  }

  const prefix = AUDIO_PREFIXES[Math.floor(Math.random() * AUDIO_PREFIXES.length)];
  const noun = AUDIO_NOUNS[Math.floor(Math.random() * AUDIO_NOUNS.length)];
  const suffix = AUDIO_SUFFIXES[Math.floor(Math.random() * AUDIO_SUFFIXES.length)];

  const full = suffix ? `${prefix} ${noun} ${suffix}` : `${prefix} ${noun}`;
  return full.slice(0, 24);
}

export function generateAbstractRoomCode(): string {
  // 40% chance to pick from curated list
  if (Math.random() < 0.4) {
    return CURATED_ROOM_CODES[Math.floor(Math.random() * CURATED_ROOM_CODES.length)];
  }

  const rawPrefix = AUDIO_PREFIXES[Math.floor(Math.random() * AUDIO_PREFIXES.length)]
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 8);
  const rawNoun = AUDIO_NOUNS[Math.floor(Math.random() * AUDIO_NOUNS.length)]
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 8);

  const num = Math.random() < 0.7
    ? [808, 303, 909, 404, 99, 7, 88, 42, 77, 505, 12, 1][Math.floor(Math.random() * 12)]
    : null;

  if (num) {
    return `${rawPrefix}-${num}`;
  }
  return `${rawPrefix}-${rawNoun}`;
}
