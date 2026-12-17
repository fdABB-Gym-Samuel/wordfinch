import { expect, test } from "vitest";
import { translationOnly } from "../../src/video/lines";

test("a translation track that repeats the line and its pinyin keeps only the translation", () => {
  expect(translationOnly("我不建议你用", "我不建议你用 wǒ bú jiànyì nǐ yòng I don't recommend you use")).toBe("I don't recommend you use");
  expect(translationOnly("如果你想说一口流利的中文", "如果你想说一口流利的中文 rúguǒ nǐ xiǎng shuō yì kǒu liúlì de zhōngwén If you want to speak fluent Chinese"))
    .toBe("If you want to speak fluent Chinese");
  expect(translationOnly("你好吗？", "你好吗？\nnǐ hǎo ma?\nHow are you?")).toBe("How are you?");
  // Latin letters in the line itself, kept as they are in the pinyin
  expect(translationOnly("我觉得HSK会让你的学习更慢", "我觉得HSK会让你的学习更慢 wǒ juéde HSK huì ràng nǐ de xuéxí gèng màn I think HSK will make your learning slower"))
    .toBe("I think HSK will make your learning slower");
  // numbers too, written the same in the line and the pinyin
  expect(translationOnly("现在我在学我的第10门语言", "现在我在学我的第10门语言 xiànzài wǒ zài xué wǒ de dì 10 mén yǔyán Now I am learning my 10th language"))
    .toBe("Now I am learning my 10th language");
  // a translation starting with something from the line keeps it
  expect(translationOnly("10个人", "10个人 10 gè rén 10 people")).toBe("10 people");
  expect(translationOnly("HSK很难", "HSK很难 HSK hěn nán HSK is hard")).toBe("HSK is hard");
  // the line in pieces, each followed by its pinyin
  expect(translationOnly("不 他们还是不会", "不 bù 他们还是不会 tāmen háishi búhuì No, they still won't.")).toBe("No, they still won't.");
});

test("an ordinary translation is left alone", () => {
  expect(translationOnly("我不建议你用", "I don't recommend you use")).toBe("I don't recommend you use");
  expect(translationOnly("我们走吧", "Let's go")).toBe("Let's go");
  expect(translationOnly("我们走吧", "我们走吧")).toBe("我们走吧");   // nothing else in it: keep what there is
});
