import type { BulkSkipReason, KeywordKind } from '../../api';
import { pluralEn, pluralRu } from '../../i18n/plural';
import type { InvalidReason } from '../../lib/termList';
import { MAX_TERM_LENGTH } from '../../lib/selection';

type Reasons = Record<BulkSkipReason | InvalidReason, string>;

const wordsEn = (count: number): string => pluralEn(count, 'word', 'words');
const wordsRu = (count: number): string => pluralRu(count, ['слово', 'слова', 'слов']);

const en = {
  placeholder: {
    require: 'For example, vue',
    include: 'For example:\nnuxt\npinia\nvite',
    exclude: 'For example, looking for work',
  } as Record<KeywordKind, string>,
  reason: {
    duplicate: 'already there',
    too_long: `longer than ${MAX_TERM_LENGTH} characters`,
    only_punctuation: 'only punctuation',
  } as Reasons,
  quoteTerm: (term: string) => `“${term}”`,
  andMore: (shown: string, rest: number) => `${shown} and ${rest} more`,
  andMoreItem: (rest: number) => `and ${rest} more`,
  willAdd: (count: number) => `${count} to add`,
  duplicates: (count: number) => `${count} already there`,
  invalid: (count: number) => `${count} not allowed`,
  duplicatesList: (terms: string) => `Already there: ${terms}`,
  invalidList: (items: string) => `Not allowed: ${items}`,
  done: 'Done',
  cancel: 'Cancel',
  addWords: (count: number) => `Add ${count} ${wordsEn(count)}`,
  add: 'Add',
  title: 'Add a list of words',
  lead: 'The words apply to the whole subscription, across all its sources, and match new messages. Put each word or phrase on a new line or separate them with commas.',
  emptyField: 'Nothing here yet',
  conflictTitle: (count: number): string =>
    count === 1 ? 'A word is in two kinds.' : 'Words in two kinds.',
  conflictText: (terms: string, count: number) =>
    `${terms} would ${count === 1 ? 'be' : 'each be'} both a stop word and a wanted word: messages with ${count === 1 ? 'it' : 'them'} will never arrive.`,
  tooManyTitle: 'Too many words.',
  tooMany: (limit: number, total: number) =>
    `You can add up to ${limit} at once, and there are ${total}. Split the list into parts.`,
  failedTitle: 'Couldn’t add.',
  failed: (message: string) => `${message} The words are still in the fields, try again.`,
  added: (count: number) => `${count} ${wordsEn(count)} added.`,
  nothingAdded: 'Nothing was added.',
  addedText: 'They’ll match messages that arrive from now on.',
  nothingAddedText: 'Every word in the list is already there or not allowed.',
  skipped: (count: number) => `Not added: ${count}`,
};

const ru: typeof en = {
  placeholder: {
    require: 'Например, vue',
    include: 'Например:\nnuxt\npinia\nвью',
    exclude: 'Например, ищу работу',
  },
  reason: {
    duplicate: 'уже есть',
    too_long: `длиннее ${MAX_TERM_LENGTH} знаков`,
    only_punctuation: 'одни знаки препинания',
  },
  quoteTerm: (term) => `«${term}»`,
  andMore: (shown, rest) => `${shown} и ещё ${rest}`,
  andMoreItem: (rest) => `и ещё ${rest}`,
  willAdd: (count) => `добавится ${count}`,
  duplicates: (count) => `уже есть ${count}`,
  invalid: (count) => `не подойдёт ${count}`,
  duplicatesList: (terms) => `Уже есть: ${terms}`,
  invalidList: (items) => `Не подойдёт: ${items}`,
  done: 'Готово',
  cancel: 'Отмена',
  addWords: (count) => `Добавить ${count} ${wordsRu(count)}`,
  add: 'Добавить',
  title: 'Добавить слова списком',
  lead: 'Слова встанут на всю подписку, на все её источники, и сработают на новые сообщения. Каждое слово или фраза с новой строки или через запятую.',
  emptyField: 'Пока пусто',
  conflictTitle: (count) =>
    count === 1 ? 'Слово в двух видах сразу.' : 'Слова в двух видах сразу.',
  conflictText: (terms, count) =>
    `${terms} ${count === 1 ? 'окажется' : 'окажутся'} и в стоп-словах, и среди нужных слов: такие сообщения не придут никогда.`,
  tooManyTitle: 'Слишком много слов.',
  tooMany: (limit, total) =>
    `За один раз можно добавить не больше ${limit}, сейчас ${total}. Разбейте список на части.`,
  failedTitle: 'Не получилось добавить.',
  failed: (message) => `${message} Слова остались в полях, попробуйте ещё раз.`,
  added: (count) => `Добавлено ${count} ${wordsRu(count)}.`,
  nothingAdded: 'Ничего не добавилось.',
  addedText: 'Они сработают на сообщения, которые придут с этого момента.',
  nothingAddedText: 'Все слова из списка уже есть или не подошли.',
  skipped: (count) => `Не добавлено: ${count}`,
};

export const bulkAddText = { en, ru };
