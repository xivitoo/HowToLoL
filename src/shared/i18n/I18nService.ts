// The current translator: replaced when the language or the champion names change, so
// components using useT re-render with the new texts.
import { normalizeLanguage } from '../../core/data/locales.ts';
import { Store } from '../lib/Store.ts';
import { Translator } from './Translator.ts';

export class I18nService {
  readonly store = new Store<{ translator: Translator }>({ translator: new Translator('en') });
  private nameOf: (id: string) => string = (id) => id;

  private publish(lang: string) {
    this.store.set({ translator: new Translator(lang, (id) => this.nameOf(id)) });
  }

  setLanguage(lang: string) {
    const normalized = normalizeLanguage(lang);
    document.documentElement.lang = normalized;
    this.publish(normalized);
  }

  // Champion names in the current language, once the database is loaded.
  setChampionNames(nameOf: (id: string) => string) {
    this.nameOf = nameOf;
    this.publish(this.store.get().translator.lang);
  }

  get t() { return this.store.get().translator.t; }
}
