import { pluralEn, pluralRu } from '../../i18n/plural';

const peopleRu = (count: number): string => pluralRu(count, ['человек', 'человека', 'человек']);

const en = {
  ownHeading: 'Deletion',
  memberHeading: 'Leaving',
  ownHint:
    'The subscription is deleted along with its matches and keywords. Sources and source sets remain and can be used in other subscriptions.',
  memberHint:
    'The subscription disappears from your list but stays with the owner and other members. You can only return if the owner adds you again.',
  othersUseIt: (count: number) =>
    `${count} other ${pluralEn(count, 'person uses', 'people use')} it now, and will lose it too.`,
  ownButton: 'Delete subscription',
  memberButton: 'Leave subscription',
  ownTitle: 'Delete the subscription?',
  memberTitle: 'Leave the subscription?',
  ownConfirm: 'Delete subscription',
  memberConfirm: 'Leave subscription',
  ownBody: (name: string) => `The “${name}” subscription and all its matches will be deleted.`,
  othersLoseIt: (count: number) =>
    `${count} ${pluralEn(count, 'person who has it will', 'people who have it will')} lose it too.`,
  irreversible: 'This can’t be undone.',
  memberBody: (name: string) =>
    `The “${name}” subscription disappears from your list along with your unread matches. The owner keeps it. You can only return if the owner adds you again.`,
};

const ru: typeof en = {
  ownHeading: 'Удаление',
  memberHeading: 'Отключение',
  ownHint:
    'Подписка удалится вместе со своими совпадениями и ключевыми словами. Источники и наборы останутся и пригодятся в других подписках.',
  memberHint:
    'Подписка пропадёт из вашего списка, а у владельца и других участников останется. Вернуться можно, только если владелец добавит вас снова.',
  othersUseIt: (count) =>
    `Сейчас ею пользуются ещё ${count} ${peopleRu(count)}: они тоже её потеряют.`,
  ownButton: 'Удалить подписку',
  memberButton: 'Отключиться от подписки',
  ownTitle: 'Удалить подписку?',
  memberTitle: 'Отключиться от подписки?',
  ownConfirm: 'Удалить подписку',
  memberConfirm: 'Отключиться',
  ownBody: (name) => `Подписка «${name}» удалится вместе со всеми совпадениями.`,
  othersLoseIt: (count) => `Её потеряют и ${count} ${peopleRu(count)}, у которых она подключена.`,
  irreversible: 'Это нельзя отменить.',
  memberBody: (name) =>
    `Подписка «${name}» пропадёт из вашего списка вместе с вашими непрочитанными. У владельца она останется. Вернуться можно, только если владелец добавит вас снова.`,
};

export const deleteText = { en, ru };
