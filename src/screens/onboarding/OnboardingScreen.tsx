import { useTheme } from '@hooks/persisted';
import { Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image, StyleSheet, View } from 'react-native';
import { Button } from '@components';
import ThemeSelectionStep from './ThemeSelectionStep';
import LanguageSelectionStep from './LanguageSelectionStep';
import SourceTestStep from './SourceTestStep';
import ImportBookStep from './ImportBookStep';
import { useState } from 'react';
import { MMKVStorage } from '@utils/mmkv/mmkv';
import { getString } from '@i18n/translations';

enum OnboardingStep {
  PICK_THEME,
  PICK_LANGUAGES,
  TEST_SOURCE,
  IMPORT_BOOK,
}

const STEP_ORDER = [
  OnboardingStep.PICK_THEME,
  OnboardingStep.PICK_LANGUAGES,
  OnboardingStep.TEST_SOURCE,
  OnboardingStep.IMPORT_BOOK,
];

export default function OnboardingScreen() {
  const theme = useTheme();
  const [step, setStep] = useState<OnboardingStep>(OnboardingStep.PICK_THEME);
  const stepIndex = STEP_ORDER.indexOf(step);
  const isLastStep = stepIndex === STEP_ORDER.length - 1;

  const renderStep = () => {
    switch (step) {
      case OnboardingStep.PICK_LANGUAGES:
        return <LanguageSelectionStep />;
      case OnboardingStep.TEST_SOURCE:
        return <SourceTestStep />;
      case OnboardingStep.IMPORT_BOOK:
        return <ImportBookStep />;
      case OnboardingStep.PICK_THEME:
      default:
        return <ThemeSelectionStep />;
    }
  };

  const renderHelptext = () => {
    switch (step) {
      case OnboardingStep.PICK_LANGUAGES:
        return getString('onboardingScreen.pickLanguages');
      case OnboardingStep.TEST_SOURCE:
        return getString('onboardingScreen.testSource');
      case OnboardingStep.IMPORT_BOOK:
        return getString('onboardingScreen.importBook');
      case OnboardingStep.PICK_THEME:
      default:
        return getString('onboardingScreen.pickATheme');
    }
  };

  const advance = () => {
    if (isLastStep) {
      MMKVStorage.set('IS_ONBOARDED', true);
      return;
    }
    setStep(STEP_ORDER[stepIndex + 1]);
  };

  return (
    <SafeAreaView style={[{ backgroundColor: theme.background }, styles.root]}>
      <Image
        source={require('../../../assets/logo.png')}
        tintColor={theme.primary}
        style={styles.logo}
      />
      <Text
        variant="headlineLarge"
        style={[{ color: theme.onBackground }, styles.headline]}
      >
        {getString('onboardingScreen.welcome')}
      </Text>
      <Text style={[{ color: theme.onBackground }, styles.helpText]}>
        {renderHelptext()}
      </Text>
      <View
        style={[
          { backgroundColor: theme.surfaceVariant },
          styles.stepContainer,
        ]}
      >
        {renderStep()}
      </View>

      <Button
        title={
          isLastStep
            ? getString('onboardingScreen.complete')
            : getString('onboardingScreen.next')
        }
        mode="contained"
        onPress={advance}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    height: '100%',
    paddingBottom: 16,
    paddingHorizontal: 16,
    paddingTop: 40,
  },
  logo: {
    width: 90,
    height: 90,
  },
  headline: {
    fontWeight: 500,
    paddingBottom: 8,
  },
  helpText: {
    fontWeight: 500,
    paddingBottom: 8,
  },
  stepContainer: {
    borderRadius: 8,
    flexBasis: '20%',
    flexGrow: 1,
    marginBottom: 16,
    paddingTop: 16,
    position: 'relative',
  },
});
