import { kk, kkTemplates } from './kk';
import { parseLang, translate } from './translate';

describe('server Kazakh', () => {
  it('leaves Russian alone and reads the language loosely', () => {
    expect(translate('Поездка завершена', 'ru')).toBe('Поездка завершена');
    expect(parseLang('kk-KZ')).toBe('kk');
    expect(parseLang('kz')).toBe('kk');
    expect(parseLang(undefined)).toBe('ru');
    expect(parseLang('en')).toBe('ru');
  });

  it('translates exact phrases and keeps unknown ones', () => {
    expect(translate('Поездка завершена', 'kk')).toBe('Сапар аяқталды');
    expect(translate('Что-то новое', 'kk')).toBe('Что-то новое');
  });

  it('puts values into templates, translating known ones', () => {
    expect(translate('Новый заказ · 1200 ₸', 'kk')).toBe('Жаңа тапсырыс · 1200 ₸');
    expect(translate('Грузовой заказ: 15 000 ₸ · Грузовик', 'kk')).toBe('Жүк тапсырысы: 15 000 ₸ · Жүк көлігі');
    expect(translate('Грузовой заказ: 15 000 ₸', 'kk')).toBe('Жүк тапсырысы: 15 000 ₸');
    expect(translate('Водитель принял вашу межгороднюю заявку', 'kk')).toBe('Жүргізуші қалааралық өтініміңізді қабылдады');
    expect(translate('Ерлан приглашает вас в рейс Ушарал → Алматы', 'kk')).toBe(
      'Ерлан сізді Ушарал → Алматы рейсіне шақырады',
    );
    expect(translate('Баланс слишком низкий (-50 ₸). Пополните баланс чтобы принимать заказы. Минимум: 0 ₸', 'kk')).toBe(
      'Баланс тым төмен (-50 ₸). Тапсырыс қабылдау үшін балансты толтырыңыз. Ең азы: 0 ₸',
    );
  });

  it('has a translation for every key and the same placeholders on both sides', () => {
    for (const [ru, target] of Object.entries(kk)) {
      expect(target.trim()).not.toBe('');
      expect(ru).not.toMatch(/\{\d\}/);
    }
    for (const [ru, target] of kkTemplates) {
      const holes = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join();
      expect(holes(target)).toBe(holes(ru));
    }
  });
});
