import React, { Ref, useEffect, useState, useCallback, useMemo } from 'react';
import {
  Linking,
  Pressable,
  View,
  StyleSheet,
  Text,
  ScrollView,
  type ScrollViewInstance,
} from 'react-native';
import { Dialog, List, Slider } from '@components';
import { getLocales } from 'expo-localization';
import { Tts, TtsEngine, TtsVoice } from '@modules/nitro-tts';
import {
  useTheme,
  useChapterGeneralSettings,
  useChapterReaderSettings,
} from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { Chip } from 'react-native-paper';
import { useNovelActions, useNovelValue } from '@screens/novel/NovelContext';
import ReaderSheetPreferenceItem from './ReaderSheetPreferenceItem';
import {
  DEFAULT_KOKORO_VOICE,
  type TtsProvider,
  KOKORO_MODEL_PAGE,
  KOKORO_MODEL_SIZE_LABEL,
  KOKORO_VOICES,
  downloadKokoroModel,
  getKokoroModelState,
  isKokoroSupported,
  subscribeKokoroModelState,
  type KokoroModelState,
} from '@services/tts/kokoro';
import {
  DEFAULT_SUPERTONIC_VOICE,
  SUPERTONIC_MODEL_SIZE_LABEL,
  SUPERTONIC_VOICES,
  downloadSupertonicModel,
  getSupertonicModelState,
  isSupertonicSupported,
  subscribeSupertonicModelState,
  type SupertonicModelState,
} from '@services/tts/supertonic';
import {
  getManualTtsModel,
  type ManualTtsProvider,
} from '@services/tts/manualModels';
import TtsManualModelsSection from './TtsManualModelsSection';

interface VoicePickerModalProps {
  visible: boolean;
  onDismiss: () => void;
  voices: TtsVoice[];
  onSelect: (voice?: TtsVoice) => void;
  currentVoice?: TtsVoice;
}

const VoicePickerModal: React.FC<VoicePickerModalProps> = ({
  visible,
  onDismiss,
  voices,
  onSelect,
  currentVoice,
}) => {
  const theme = useTheme();
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  // Get system language safely using getLocales()
  const systemLocale = getLocales()[0]?.languageCode || 'en';

  // Get unique languages from voices
  const availableLanguages = useMemo(() => {
    const languages = new Set<string>();
    voices.forEach(voice => {
      if (voice.language) {
        const lang = voice.language.split('-')[0];
        languages.add(lang);
      }
    });
    return Array.from(languages).sort((a, b) => {
      // System language first
      if (a === systemLocale) return -1;
      if (b === systemLocale) return 1;
      return a.localeCompare(b);
    });
  }, [voices, systemLocale]);

  // Filter voices by selected languages
  const filteredVoices = useMemo(() => {
    if (selectedLanguages.length === 0) {
      // Show system language voices by default
      return voices.filter(voice => {
        const lang = voice.language?.split('-')[0];
        return lang === systemLocale;
      });
    }

    return voices.filter(voice => {
      const lang = voice.language?.split('-')[0];
      return lang && selectedLanguages.includes(lang);
    });
  }, [voices, selectedLanguages, systemLocale]);

  const toggleLanguage = (lang: string) => {
    setSelectedLanguages(prev => {
      if (prev.includes(lang)) {
        return prev.filter(l => l !== lang);
      } else {
        return [...prev, lang];
      }
    });
  };

  const handleDismiss = () => {
    setSelectedLanguages([]);
    onDismiss();
  };

  return (
    <Dialog.Root
      visible={visible}
      onDismiss={handleDismiss}
      surfaceStyle={styles.modalContent}
    >
      <Dialog.Title>{getString('tts.selectVoice')}</Dialog.Title>
      <Dialog.Content>
        <View style={styles.languageFilterContainer}>
          <Text style={[styles.filterLabel, { color: theme.onSurfaceVariant }]}>
            {getString('tts.filterByLanguage')}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.languageChipsScroll}
          >
            {availableLanguages.map(lang => {
              const isSelected = selectedLanguages.includes(lang);
              const isSystemLang = lang === systemLocale;
              const showingSystemOnly = selectedLanguages.length === 0;
              const isActive =
                isSelected || (showingSystemOnly && isSystemLang);

              return (
                <Chip
                  key={lang}
                  selected={isActive}
                  onPress={() => toggleLanguage(lang)}
                  style={[
                    styles.languageChip,
                    isActive && { backgroundColor: theme.primary },
                  ]}
                  textStyle={[
                    styles.languageChipText,
                    { color: isActive ? theme.onPrimary : theme.onSurface },
                  ]}
                >
                  {lang.toUpperCase()}
                  {isSystemLang ? ` ${getString('tts.systemSuffix')}` : null}
                </Chip>
              );
            })}
          </ScrollView>
        </View>
      </Dialog.Content>
      <Dialog.ScrollArea>
        <ScrollView style={styles.voiceList}>
          <Pressable
            style={[
              styles.voiceItem,
              !currentVoice && { backgroundColor: theme.surfaceVariant },
            ]}
            onPress={() => {
              onSelect(undefined);
              handleDismiss();
            }}
          >
            <View style={styles.voiceItemContent}>
              <Text style={[styles.voiceItemText, { color: theme.onSurface }]}>
                {getString('tts.systemDefault')}
              </Text>
            </View>
            {!currentVoice ? (
              <Text style={[styles.checkIcon, { color: theme.primary }]}>
                ✓
              </Text>
            ) : null}
          </Pressable>
          {filteredVoices.length === 0 ? (
            <Text
              style={[styles.noVoicesText, { color: theme.onSurfaceVariant }]}
            >
              {getString('tts.noVoicesForLanguages')}
            </Text>
          ) : (
            filteredVoices.map((voice: TtsVoice, index: number) => (
              <Pressable
                key={voice.identifier || index}
                style={[
                  styles.voiceItem,
                  currentVoice?.identifier === voice.identifier && {
                    backgroundColor: theme.surfaceVariant,
                  },
                ]}
                onPress={() => {
                  onSelect(voice);
                  handleDismiss();
                }}
              >
                <View style={styles.voiceItemContent}>
                  <Text
                    style={[styles.voiceItemText, { color: theme.onSurface }]}
                  >
                    {voice.name}
                  </Text>
                  {voice.language ? (
                    <Text
                      style={[
                        styles.voiceItemLanguage,
                        { color: theme.onSurfaceVariant },
                      ]}
                    >
                      {voice.language}
                    </Text>
                  ) : null}
                </View>
                {currentVoice?.identifier === voice.identifier ? (
                  <Text style={[styles.checkIcon, { color: theme.primary }]}>
                    ✓
                  </Text>
                ) : null}
              </Pressable>
            ))
          )}
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Dialog.Action onPress={handleDismiss}>
          {getString('common.cancel')}
        </Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

interface EnginePickerModalProps {
  visible: boolean;
  onDismiss: () => void;
  engines: TtsEngine[];
  onSelect: (engine?: TtsEngine) => void;
  currentEngine?: TtsEngine;
}

const EnginePickerModal: React.FC<EnginePickerModalProps> = ({
  visible,
  onDismiss,
  engines,
  onSelect,
  currentEngine,
}) => {
  const theme = useTheme();

  return (
    <Dialog.Root
      visible={visible}
      onDismiss={onDismiss}
      surfaceStyle={styles.modalContent}
    >
      <Dialog.Title>{getString('tts.selectEngine')}</Dialog.Title>
      <Dialog.ScrollArea>
        <ScrollView style={styles.voiceList}>
          <Pressable
            style={[
              styles.voiceItem,
              !currentEngine && { backgroundColor: theme.surfaceVariant },
            ]}
            onPress={() => {
              onSelect(undefined);
              onDismiss();
            }}
          >
            <View style={styles.voiceItemContent}>
              <Text style={[styles.voiceItemText, { color: theme.onSurface }]}>
                {getString('tts.systemDefault')}
              </Text>
            </View>
            {!currentEngine ? (
              <Text style={[styles.checkIcon, { color: theme.primary }]}>
                ✓
              </Text>
            ) : null}
          </Pressable>
          {engines.map(engine => (
            <Pressable
              key={engine.name}
              style={[
                styles.voiceItem,
                currentEngine?.name === engine.name && {
                  backgroundColor: theme.surfaceVariant,
                },
              ]}
              onPress={() => {
                onSelect(engine);
                onDismiss();
              }}
            >
              <View style={styles.voiceItemContent}>
                <Text
                  style={[styles.voiceItemText, { color: theme.onSurface }]}
                >
                  {engine.label}
                </Text>
              </View>
              {currentEngine?.name === engine.name ? (
                <Text style={[styles.checkIcon, { color: theme.primary }]}>
                  ✓
                </Text>
              ) : null}
            </Pressable>
          ))}
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Dialog.Action onPress={onDismiss}>
          {getString('common.cancel')}
        </Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

interface TTSTabProps {
  scrollRef?: Ref<ScrollViewInstance>;
}

const TTSTab = ({ scrollRef }: TTSTabProps) => {
  const theme = useTheme();
  const { TTSEnable = true, setChapterGeneralSettings } =
    useChapterGeneralSettings();

  const { tts, setChapterReaderSettings } = useChapterReaderSettings();
  const novelSettings = useNovelValue('novelSettings');
  const { setNovelSettings } = useNovelActions();
  const [engines, setEngines] = useState<TtsEngine[]>([]);
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [engineModalVisible, setEngineModalVisible] = useState(false);
  const [voiceModalVisible, setVoiceModalVisible] = useState(false);
  const [dragRate, setDragRate] = useState<number>();
  const [dragPitch, setDragPitch] = useState<number>();
  const [modelState, setModelState] =
    useState<KokoroModelState>(getKokoroModelState);
  const [supertonicModelState, setSupertonicModelState] =
    useState<SupertonicModelState>(getSupertonicModelState);
  const [, setManualModelsRevision] = useState(0);
  const provider = tts?.provider ?? 'system';
  const manualModel = (name: ManualTtsProvider) => getManualTtsModel(name);
  const manualKokoro = manualModel('kokoro');
  const manualSupertonic = manualModel('supertonic');

  useEffect(() => {
    const subscription = subscribeKokoroModelState(setModelState);
    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const subscription = subscribeSupertonicModelState(setSupertonicModelState);
    return () => {
      subscription.remove();
    };
  }, []);

  const setProvider = useCallback(
    (next: TtsProvider) => {
      setChapterReaderSettings({
        tts: {
          ...tts,
          provider: next,
          kokoroVoice: tts?.kokoroVoice ?? DEFAULT_KOKORO_VOICE,
          supertonicVoice: tts?.supertonicVoice ?? DEFAULT_SUPERTONIC_VOICE,
          supertonicSteps: tts?.supertonicSteps ?? 10,
        },
      });
    },
    [tts, setChapterReaderSettings],
  );

  const handleKokoroDownload = useCallback(() => {
    void downloadKokoroModel().catch(() => undefined);
  }, []);

  const openKokoroPage = useCallback(() => {
    void Linking.openURL(KOKORO_MODEL_PAGE).catch(() => undefined);
  }, []);

  // Android only; resolves empty on iOS, which hides the Engine row below.
  useEffect(() => {
    Tts.getEngines().then(res => {
      setEngines([...res].sort((a, b) => a.label.localeCompare(b.label)));
    });
  }, []);

  // Voices belong to a specific engine, so refetch whenever it changes.
  const engineName = tts?.engine?.name;
  useEffect(() => {
    Tts.getVoices(engineName).then(res => {
      setVoices([...res].sort((a, b) => a.name.localeCompare(b.name)));
    });
  }, [engineName]);

  const handleEngineSelect = useCallback(
    (engine?: TtsEngine) => {
      // Voice identifiers are engine-scoped, so switching engines clears the
      // previously selected voice rather than carrying over a stale one.
      setChapterReaderSettings({
        tts: { ...tts, engine, voice: undefined },
      });
    },
    [tts, setChapterReaderSettings],
  );

  const handleVoiceSelect = useCallback(
    (voice?: TtsVoice) => {
      setChapterReaderSettings({ tts: { ...tts, voice } });
    },
    [tts, setChapterReaderSettings],
  );

  return (
    <>
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.contentContainer}
      >
        <View style={styles.section}>
          <List.SubHeader theme={theme}>
            {getString('tts.title')}
          </List.SubHeader>

          <ReaderSheetPreferenceItem
            label={getString('tts.enable')}
            value={TTSEnable}
            onPress={() => setChapterGeneralSettings({ TTSEnable: !TTSEnable })}
            theme={theme}
          />

          {TTSEnable ? (
            <>
              {engines.length > 0 && provider === 'system' ? (
                <List.Item
                  title={getString('tts.engine')}
                  description={
                    tts?.engine?.label || getString('tts.systemDefault')
                  }
                  onPress={() => setEngineModalVisible(true)}
                  right="chevron-right"
                  theme={theme}
                />
              ) : null}

              <ReaderSheetPreferenceItem
                label={getString('tts.kokoroLocal')}
                description={getString('tts.kokoroLocalDesc')}
                value={provider === 'kokoro'}
                onPress={() =>
                  setProvider(provider === 'kokoro' ? 'system' : 'kokoro')
                }
                theme={theme}
              />

              <ReaderSheetPreferenceItem
                label={getString('tts.supertonicLocal')}
                description={getString('tts.supertonicLocalDesc')}
                value={provider === 'supertonic'}
                onPress={() =>
                  setProvider(
                    provider === 'supertonic' ? 'system' : 'supertonic',
                  )
                }
                theme={theme}
              />

              <TtsManualModelsSection
                onChanged={() =>
                  setManualModelsRevision(revision => revision + 1)
                }
              />

              {provider === 'system' ? (
                <List.Item
                  title={getString('tts.voice')}
                  description={
                    tts?.voice?.name || getString('tts.systemDefault')
                  }
                  onPress={() => setVoiceModalVisible(true)}
                  right="chevron-right"
                  theme={theme}
                />
              ) : null}

              {provider === 'kokoro' ? (
                <View
                  style={[
                    styles.kokoroCard,
                    {
                      backgroundColor: theme.surfaceVariant,
                      borderColor: theme.outlineVariant,
                    },
                  ]}
                >
                  <Text
                    style={[styles.kokoroTitle, { color: theme.onSurface }]}
                  >
                    {getString('tts.modelTitle', {
                      model: 'Kokoro',
                      size: KOKORO_MODEL_SIZE_LABEL,
                    })}
                  </Text>
                  <Text
                    style={[
                      styles.kokoroText,
                      { color: theme.onSurfaceVariant },
                    ]}
                  >
                    {getString('tts.modelDownloadedOnce')}
                  </Text>
                  <Text
                    style={[
                      styles.kokoroStatus,
                      {
                        color:
                          modelState.status === 'ready'
                            ? theme.primary
                            : theme.onSurfaceVariant,
                      },
                    ]}
                  >
                    {!isKokoroSupported()
                      ? getString('tts.modelUnsupportedBuild')
                      : manualKokoro
                      ? getString('tts.modelManualImported')
                      : modelState.status === 'ready'
                      ? getString('tts.modelReady')
                      : modelState.status === 'downloading'
                      ? getString('tts.modelDownloading', {
                          percent: Math.round(modelState.progress * 100),
                        })
                      : modelState.error
                      ? getString('tts.modelError', {
                          error: modelState.error,
                        })
                      : getString('tts.modelPending')}
                  </Text>
                  <View style={styles.kokoroActions}>
                    {!manualKokoro ? (
                      <Pressable
                        onPress={handleKokoroDownload}
                        disabled={!isKokoroSupported()}
                        style={[
                          styles.kokoroButton,
                          {
                            backgroundColor: theme.primary,
                            opacity: isKokoroSupported() ? 1 : 0.5,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.kokoroButtonText,
                            { color: theme.onPrimary },
                          ]}
                        >
                          {getString('tts.downloadModel')}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={openKokoroPage}
                      style={[
                        styles.kokoroButton,
                        styles.kokoroLinkButton,
                        { borderColor: theme.outline },
                      ]}
                    >
                      <Text
                        style={[
                          styles.kokoroButtonText,
                          { color: theme.onSurface },
                        ]}
                      >
                        {getString('tts.openLink')}
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={[styles.kokoroHint, { color: theme.outline }]}>
                    {getString('tts.voice')}
                  </Text>
                  <View style={styles.kokoroVoices}>
                    {KOKORO_VOICES.map(voice => {
                      const active =
                        (tts?.kokoroVoice ?? DEFAULT_KOKORO_VOICE) === voice.id;
                      return (
                        <Chip
                          key={voice.id}
                          selected={active}
                          onPress={() =>
                            setChapterReaderSettings({
                              tts: { ...tts, kokoroVoice: voice.id },
                            })
                          }
                          style={[
                            styles.languageChip,
                            active && { backgroundColor: theme.primary },
                          ]}
                          textStyle={[
                            styles.languageChipText,
                            {
                              color: active ? theme.onPrimary : theme.onSurface,
                            },
                          ]}
                        >
                          {voice.name}
                        </Chip>
                      );
                    })}
                  </View>
                  <ReaderSheetPreferenceItem
                    label={getString('tts.chapterPrecache')}
                    description={getString('tts.chapterPrecacheDesc')}
                    value={tts?.kokoroPrecache === true}
                    onPress={() =>
                      setChapterReaderSettings({
                        tts: {
                          ...tts,
                          kokoroPrecache: tts?.kokoroPrecache !== true,
                        },
                      })
                    }
                    theme={theme}
                  />
                </View>
              ) : null}

              {provider === 'supertonic' ? (
                <View
                  style={[
                    styles.kokoroCard,
                    {
                      backgroundColor: theme.surfaceVariant,
                      borderColor: theme.outlineVariant,
                    },
                  ]}
                >
                  <Text
                    style={[styles.kokoroTitle, { color: theme.onSurface }]}
                  >
                    {getString('tts.modelTitle', {
                      model: 'Supertonic',
                      size: SUPERTONIC_MODEL_SIZE_LABEL,
                    })}
                  </Text>
                  <Text
                    style={[
                      styles.kokoroStatus,
                      {
                        color:
                          supertonicModelState.status === 'ready'
                            ? theme.primary
                            : theme.onSurfaceVariant,
                      },
                    ]}
                  >
                    {!isSupertonicSupported()
                      ? getString('tts.modelUnsupportedBuild')
                      : manualSupertonic
                      ? getString('tts.modelManualImported')
                      : supertonicModelState.status === 'ready'
                      ? getString('tts.modelReady')
                      : supertonicModelState.status === 'downloading'
                      ? getString('tts.modelDownloading', {
                          percent: Math.round(
                            supertonicModelState.progress * 100,
                          ),
                        })
                      : supertonicModelState.error
                      ? getString('tts.modelError', {
                          error: supertonicModelState.error,
                        })
                      : getString('tts.modelPending')}
                  </Text>
                  {!manualSupertonic ? (
                    <View style={styles.kokoroActions}>
                      <Pressable
                        onPress={() => void downloadSupertonicModel()}
                        disabled={!isSupertonicSupported()}
                        style={[
                          styles.kokoroButton,
                          {
                            backgroundColor: theme.primary,
                            opacity: isSupertonicSupported() ? 1 : 0.5,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.kokoroButtonText,
                            { color: theme.onPrimary },
                          ]}
                        >
                          {getString('tts.downloadModel')}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                  <Text style={[styles.kokoroHint, { color: theme.outline }]}>
                    {getString('tts.voice')}
                  </Text>
                  <View style={styles.kokoroVoices}>
                    {SUPERTONIC_VOICES.map(voice => {
                      const active =
                        (tts?.supertonicVoice ?? DEFAULT_SUPERTONIC_VOICE) ===
                        voice.id;
                      return (
                        <Chip
                          key={voice.id}
                          selected={active}
                          onPress={() =>
                            setChapterReaderSettings({
                              tts: { ...tts, supertonicVoice: voice.id },
                            })
                          }
                          style={[
                            styles.languageChip,
                            active && { backgroundColor: theme.primary },
                          ]}
                          textStyle={[
                            styles.languageChipText,
                            {
                              color: active ? theme.onPrimary : theme.onSurface,
                            },
                          ]}
                        >
                          {voice.id}
                        </Chip>
                      );
                    })}
                  </View>
                  <View style={styles.sliderSection}>
                    <Text
                      style={[styles.sliderLabel, { color: theme.onSurface }]}
                    >
                      {getString('tts.qualitySteps', {
                        value: tts?.supertonicSteps ?? 10,
                      })}
                    </Text>
                    <Slider
                      value={tts?.supertonicSteps ?? 10}
                      min={2}
                      max={12}
                      step={1}
                      accessibilityLabel={getString('tts.qualityStepsA11y')}
                      onSlidingComplete={value =>
                        setChapterReaderSettings({
                          tts: { ...tts, supertonicSteps: value },
                        })
                      }
                    />
                  </View>
                </View>
              ) : null}

              <View style={styles.sliderSection}>
                <Text style={[styles.sliderLabel, { color: theme.onSurface }]}>
                  {getString('tts.speed', {
                    value: (
                      dragRate ??
                      novelSettings.ttsRate ??
                      tts?.rate ??
                      1
                    ).toFixed(1),
                  })}
                </Text>
                <Slider
                  value={dragRate ?? novelSettings.ttsRate ?? tts?.rate ?? 1}
                  min={0.1}
                  max={5}
                  step={0.1}
                  accessibilityLabel={getString('tts.speedA11y')}
                  onValueChange={setDragRate}
                  onSlidingComplete={value => {
                    setDragRate(undefined);
                    setChapterReaderSettings({ tts: { ...tts, rate: value } });
                    setNovelSettings({ ...novelSettings, ttsRate: value });
                  }}
                />
              </View>

              {provider === 'system' ? (
                <View style={styles.sliderSection}>
                  <Text
                    style={[styles.sliderLabel, { color: theme.onSurface }]}
                  >
                    {getString('tts.pitch', {
                      value: (
                        dragPitch ??
                        novelSettings.ttsPitch ??
                        tts?.pitch ??
                        1
                      ).toFixed(1),
                    })}
                  </Text>
                  <Slider
                    value={
                      dragPitch ?? novelSettings.ttsPitch ?? tts?.pitch ?? 1
                    }
                    min={0.1}
                    max={5}
                    step={0.1}
                    accessibilityLabel={getString('tts.pitchA11y')}
                    onValueChange={setDragPitch}
                    onSlidingComplete={value => {
                      setDragPitch(undefined);
                      setChapterReaderSettings({
                        tts: { ...tts, pitch: value },
                      });
                      setNovelSettings({ ...novelSettings, ttsPitch: value });
                    }}
                  />
                </View>
              ) : null}

              <ReaderSheetPreferenceItem
                description={getString(
                  'readerScreen.bottomSheet.ttsAutoPageAdvanceDescription',
                )}
                label={getString('tts.autoPageAdvance')}
                value={tts?.autoPageAdvance === true}
                onPress={() =>
                  setChapterReaderSettings({
                    tts: {
                      ...tts,
                      autoPageAdvance: !(tts?.autoPageAdvance === true),
                    },
                  })
                }
                theme={theme}
              />

              <ReaderSheetPreferenceItem
                description={getString(
                  'readerScreen.bottomSheet.ttsScrollToTopDescription',
                )}
                label={getString('tts.scrollToTop')}
                value={tts?.scrollToTop !== false}
                onPress={() =>
                  setChapterReaderSettings({
                    tts: { ...tts, scrollToTop: !(tts?.scrollToTop !== false) },
                  })
                }
                theme={theme}
              />
            </>
          ) : null}
        </View>

        <View style={styles.bottomSpacing} />
      </ScrollView>

      <EnginePickerModal
        visible={engineModalVisible}
        onDismiss={() => setEngineModalVisible(false)}
        engines={engines}
        onSelect={handleEngineSelect}
        currentEngine={tts?.engine}
      />
      <VoicePickerModal
        visible={voiceModalVisible}
        onDismiss={() => setVoiceModalVisible(false)}
        voices={voices}
        onSelect={handleVoiceSelect}
        currentVoice={tts?.voice}
      />
    </>
  );
};

export default React.memo(TTSTab);

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingBottom: 24,
  },
  section: {
    marginVertical: 8,
  },
  sliderSection: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  sliderLabel: {
    fontSize: 16,
    marginBottom: 8,
  },
  bottomSpacing: {
    height: 24,
  },
  modalContent: {
    maxHeight: '80%',
  },
  languageFilterContainer: {
    marginBottom: 16,
  },
  filterLabel: {
    fontSize: 12,
    marginBottom: 8,
  },
  languageChipsScroll: {
    flexGrow: 0,
  },
  languageChip: {
    marginEnd: 8,
    marginBottom: 8,
  },
  voiceList: {
    maxHeight: 350,
    marginTop: 8,
  },
  voiceItem: {
    borderCurve: 'continuous',
    borderRadius: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    marginBottom: 4,
  },
  voiceItemContent: {
    flex: 1,
  },
  voiceItemText: {
    fontSize: 16,
    marginBottom: 4,
  },
  voiceItemLanguage: {
    fontSize: 12,
  },
  noVoicesText: {
    textAlign: 'center',
    padding: 20,
    fontSize: 14,
  },
  languageChipText: {
    fontSize: 12,
  },
  checkIcon: {
    fontSize: 16,
  },
  kokoroCard: {
    borderRadius: 16,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    padding: 14,
  },
  kokoroTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  kokoroText: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  kokoroStatus: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 8,
  },
  kokoroActions: {
    flexDirection: 'row',
    marginTop: 12,
  },
  kokoroButton: {
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginEnd: 10,
  },
  kokoroLinkButton: {
    borderWidth: 1,
  },
  kokoroButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  kokoroHint: {
    fontSize: 11,
    marginTop: 14,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  kokoroVoices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
});
