import { useQueryClient } from '@tanstack/react-query';
import { api, type Me } from '../api';
import { Segmented } from '../components/ui/Segmented';
import { setLocale, useLocale, type Locale } from './locale';

/** Each language is named in itself, so it can be found from the other one. */
const OPTIONS: { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'ru', label: 'Русский' },
];

const LABEL: Record<Locale, string> = { en: 'Language', ru: 'Язык' };

/** `signedIn` saves the choice to the account, so the bot switches too. */
export function LanguageSwitcher({
  signedIn = false,
  className,
}: {
  signedIn?: boolean;
  className?: string;
}): JSX.Element {
  const locale = useLocale();
  const queryClient = useQueryClient();

  const change = async (next: Locale) => {
    if (next === locale) return;
    if (signedIn) {
      // The page switches even if the account could not be saved.
      await api.saveLocale(next).catch(() => undefined);
      // The cached account must agree before the tree remounts and reads it.
      queryClient.setQueryData<Me>(['me'], (me) => me && { ...me, locale: next });
    }
    setLocale(next);
    // Server responses carry text in the old language. Signed out there are none,
    // and refetching the account would take the sign-in page down with its code.
    if (signedIn) void queryClient.invalidateQueries();
  };

  return (
    <Segmented
      className={className}
      label={LABEL[locale]}
      options={OPTIONS}
      value={locale}
      onChange={(next) => void change(next)}
    />
  );
}
