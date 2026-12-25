import {isChinese,t} from './i18n.mjs';

export const languages={zh:['中文','Chinese'],en:['英文','English']};

export function templateLanguages(item) {
  return Object.keys(languages).filter(code=>code===item.language||item.translations?.includes(code));
}

export function templateEdition(item,preferred=isChinese()?'zh':'en') {
  if (item.translations?.includes(preferred)) {
    return {
      language: preferred,
      cover: `assets/templates/editions/${preferred}/${item.id}.png`,
      directory: `templates/editions/${preferred}/${item.id}`,
    };
  }
  return {
    language: item.language,
    cover: item.cover ?? item.preview,
    directory: item.directory ?? (item.entry ? `templates/projects/${item.id}` : 'templates'),
  };
}

export function documentLanguageSelect(codes,selected) {
  const select=document.createElement('select');
  select.setAttribute('aria-label',t('文档语言','Document language'));
  for(const code of codes)select.add(new Option(t(...languages[code]),code));
  select.value=selected;
  return select;
}
