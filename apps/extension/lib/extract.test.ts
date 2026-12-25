import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getPageInfo } from './extract';
import * as siteRules from './site-rules';

const LINES = [
  '李木田抬起头来，望着远处的青山沉默不语。',
  '“好。”',
  '他点了点头，转身便向着村子里走了回去。',
  '“……”',
  '“父亲！”',
  '身后传来一阵急促的脚步声，越来越近了。',
];
const asParagraphs = (lines: string[]) => lines.map((l) => `<p>${l}</p>`).join('');
const extracted = () => getPageInfo().paragraphs;

beforeEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('short lines on unknown sites', () => {
  it('keeps short dialogue in reading order', () => {
    document.body.innerHTML = `<div id="content">${asParagraphs(LINES)}</div>`;
    expect(extracted()).toEqual(LINES);
  });

  it('leaves out menus, links and labels away from the story', () => {
    document.body.innerHTML = [
      '<nav><p>首页</p><p>这里是一个很长很长的导航栏说明文字</p></nav>',
      '<ul><li>玄幻</li><li>都市</li></ul>',
      `<div id="content">${asParagraphs(LINES)}<p><a href="/2">下一章</a></p></div>`,
    ].join('');
    const got = extracted();
    expect(got.slice(0, LINES.length)).toEqual(LINES);
    for (const label of ['首页', '玄幻', '都市', '下一章']) expect(got).not.toContain(label);
  });
});

describe('short lines on sites with a rule', () => {
  beforeEach(() => {
    vi.spyOn(siteRules, 'matchSiteRule').mockReturnValue({
      hostname: 'example.com',
      containerSelectors: '#txt',
    });
  });

  it('keeps them in <p> chapters but skips link-only lines', () => {
    document.body.innerHTML = `<div id="txt">${asParagraphs(LINES)}<p><a href="/2">下一章</a></p></div>`;
    expect(extracted()).toEqual(LINES);
  });

  it('keeps them in <br> chapters', () => {
    document.body.innerHTML = `<div id="txt">${LINES.join('<br><br>')}</div>`;
    expect(extracted()).toEqual(LINES);
  });

  it('still finds nothing to translate in an English chapter', () => {
    const english = ['He looked up at the hills.', 'Yes.', '"Father!"', 'Footsteps came closer.'];
    document.body.innerHTML = `<div id="txt">${asParagraphs(english)}</div>`;
    expect(extracted()).toEqual([]);
  });
});
