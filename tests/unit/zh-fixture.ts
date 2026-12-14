import { encodeRow } from "../../src/packs/zh/cedict";
import { ZhDictionary } from "../../src/packs/zh/dictionary";

const E = (trad: string, simp: string, pinyin: string, senses: string[], freq: number) =>
  encodeRow({ trad, simp, pinyin, senses }, freq);

export const FIXTURE_ROWS = [
  E("發展", "发展", "fa1 zhan3", ["development", "to develop"], 1000),
  E("發展中", "发展中", "fa1 zhan3 zhong1", ["developing"], 300),
  E("中國", "中国", "Zhong1 guo2", ["China"], 2000),
  E("國家", "国家", "guo2 jia1", ["country", "nation"], 1500),
  E("家", "家", "jia1", ["home", "family"], 800),
  E("中", "中", "zhong1", ["middle"], 500),
  E("我", "我", "wo3", ["I", "me"], 5000),
  E("學習", "学习", "xue2 xi2", ["to learn", "to study"], 900),
  E("中文", "中文", "Zhong1 wen2", ["Chinese language"], 400),
  E("家裡", "家里", "jia1 li3", ["home"], 600),
  E("了", "了", "le5", ["(completed action marker)"], 4000),
  E("了", "了", "liao3", ["to finish"], 4000),
  E("乾", "干", "gan1", ["dry"], 700),
  E("幹", "干", "gan4", ["to do"], 700),
  E("Ａ", "Ａ", "A", ["variant of A"], 0),
];

export const fixtureDictionary = () => ZhDictionary.fromRows(FIXTURE_ROWS, 60_101_967);
