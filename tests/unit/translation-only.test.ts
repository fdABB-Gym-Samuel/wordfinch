import { expect, test } from "vitest";
import { translationOnly } from "../../src/video/lines";

test("a translation track that repeats the line and its pinyin keeps only the translation", () => {
  expect(translationOnly("我不建议你用", "我不建议你用 wǒ bú jiànyì nǐ yòng I don't recommend you use")).toBe("I don't recommend you use");
  expect(translationOnly("如果你想说一口流利的中文", "如果你想说一口流利的中文 rúguǒ nǐ xiǎng shuō yì kǒu liúlì de zhōngwén If you want to speak fluent Chinese"))
    .toBe("If you want to speak fluent Chinese");
  expect(translationOnly("你好吗？", "你好吗？\nnǐ hǎo ma?\nHow are you?")).toBe("How are you?");
});

test("an ordinary translation is left alone", () => {
  expect(translationOnly("我不建议你用", "I don't recommend you use")).toBe("I don't recommend you use");
  expect(translationOnly("我们走吧", "Let's go")).toBe("Let's go");
  expect(translationOnly("我们走吧", "我们走吧")).toBe("我们走吧");   // nothing else in it: keep what there is
});
