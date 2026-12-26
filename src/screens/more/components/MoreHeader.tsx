import { Appbar, List } from '@components';
import { AboutScreenProps } from '@navigators/types';
import { ThemeColors } from '@theme/types';

interface MoreHeaderProps {
  title: string;
  navigation: AboutScreenProps['navigation'];
  theme: ThemeColors;
  goBack?: boolean;
}

export const MoreHeader = ({
  title,
  navigation,
  theme,
  goBack,
}: MoreHeaderProps) => (
  <>
    <Appbar
      title={title}
      handleGoBack={goBack ? navigation.goBack : undefined}
      mode="small"
      theme={theme}
    />
    <List.Divider theme={theme} />
  </>
);
