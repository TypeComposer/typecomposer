
import { AnyARecord } from "dns";
import { computed, refNumber, RefString, refString } from "..";

export type Locale = "en";

const translationModules: Record<string, LazyModule<any>> = {
};

const translationKeysCache: Map<string, { key: string }> = new Map();

function generateTranslationKey(text: string): { key: string } {
    const key = text.toLowerCase().replace(/\s+/g, '_').replace(/[^\w_]/g, '');
    if (translationKeysCache.has(key)) {
        return translationKeysCache.get(key)!;
    }
    const translationKey = { key };
    translationKeysCache.set(key, translationKey);
    return translationKey;
}

const translationCache: WeakMap<{ key: string }, { ref: RefString, params: Record<string, string | number | refString | refNumber> }[]> = new WeakMap();

export function t(
    message: string,
    params: Record<string, string | number | refString | refNumber> = {}
): RefString {
    const translationKey = generateTranslationKey(message);
    const cached = translationCache.get(translationKey) || [];
    let ref: any;
    if (
        Object.keys(params).length > 0) {
        // @ts-ignore
        ref = computed((_c__tc_) => {
            return message.replace(
                /\{(\w+)\}/g,
                (match, key) => {
                    return params[key] !== undefined
                        ? String(_c__tc_.put(params[key]).valueOf())
                        : match;
                }
            );
        });
        cached.push({ ref, params });
    }
    else {
        const existingRef = cached.find((entry) => Object.keys(entry.params).length === 0)?.ref;
        if (existingRef) {
            ref = existingRef;
        } else {
            ref = new RefString(message);
            cached.push({ ref, params });
        }
    }
    translationCache.set(translationKey, cached);
    return ref;
}

function changeLocale(locale: Locale) {
    const loader = translationModules[locale];
    if (loader) {
        loader().then((module) => {
            const translations = module.default;
            const translationEntries = Object.entries(translations);
            for (const [key, value] of translationEntries) {
                const refs = translationCache.get(translationKeysCache.get(key));
                for (const { ref, params } of refs || []) {
                    ref.value = ((value as string) || "").replace(
                        /\{(\w+)\}/g,
                        (match, key) => {
                            return params[key] !== undefined
                                ? String(params[key].valueOf())
                                : match;
                        }
                    )
                }
            }
        }).catch((error) => {
            console.error(`Failed to load translations for locale "${locale}":`, error);
        });
    } else {
        console.warn(`No translation loader registered for locale "${locale}"`);
    }
}

type LazyModule<T> = () => Promise<any>;



function registerTranslation(locale: Locale, loader: LazyModule<AnyARecord>): void {
    translationModules[locale] = loader;
}

(globalThis as any).TypeComposerTranslations = {
    t,
    changeLocale,
    registerTranslation,
    Locales: ["en"],
};

