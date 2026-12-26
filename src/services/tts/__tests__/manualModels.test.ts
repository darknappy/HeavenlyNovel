import { detectModel, type ScannedFile } from '../manualModels';

jest.mock('expo-file-system', () => ({
  Directory: class Directory {},
  File: class File {},
  Paths: { document: '/mock/documents' },
}));

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: jest.fn(),
    set: jest.fn(),
  }),
}));

const scanned = (...names: string[]): ScannedFile[] =>
  names.map(name => ({
    file: {} as ScannedFile['file'],
    name,
    lowerName: name.toLowerCase(),
  }));

describe('manual TTS model detection', () => {
  it('detects a Supertonic voice saved with an encoded folder name', () => {
    const selection = detectModel(
      scanned(
        'duration_predictor_xnnpack_fp32.pte',
        'text_encoder_xnnpack_fp32.pte',
        'unicode_indexer.json',
        'vector_estimator_xnnpack_int8.pte',
        'vocoder_xnnpack_int8.pte',
        'voice_styles%2FF1.json',
      ),
    );

    expect(selection).toMatchObject({
      provider: 'supertonic',
      voiceStyles: [expect.objectContaining({ id: 'F1' })],
    });
  });

  it('still detects a Supertonic voice saved as a plain file name', () => {
    const selection = detectModel(
      scanned(
        'duration_predictor_xnnpack_fp32.pte',
        'text_encoder_xnnpack_fp32.pte',
        'unicode_indexer.json',
        'vector_estimator_xnnpack_int8.pte',
        'vocoder_xnnpack_int8.pte',
        'M3.json',
      ),
    );

    expect(selection).toMatchObject({
      provider: 'supertonic',
      voiceStyles: [expect.objectContaining({ id: 'M3' })],
    });
  });
});
