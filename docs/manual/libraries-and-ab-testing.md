# Libraries and A/B testing

## Libraries

![A library named Code review kit with three prompts](images/libraries.png)

A library is a named group of prompts, for example everything you use for one client or for code review. A prompt can be in several libraries, or none, and keeps its category and context.

On the **Libraries** page, name a library and click **Create Library**. Select the library and choose a prompt in **Add a prompt to this library** (W-70). Each prompt in the library has a **Remove** button (W-71).

## A/B testing

![An experiment with two variants and its results](images/ab-testing.png)

Use this page to keep score when you try two or more wordings of a prompt. You run each wording yourself, wherever you use it, and note how it did; the page does not send anything to a model. To have a model answer both and judge the answers without knowing which is which, see [Comparisons](#comparisons).

On the **A/B testing** page:

1. Enter an experiment name and click **Create Experiment**.
2. Add each variant's text and click **Add Variant**.
3. Choose a variant and click **Log Result**. The **Results Summary** updates, and the experiment, its variants and its results are still there after a restart (W-75).

### Comparisons

`promptpro compare --save` in a terminal gives two prompts the same inputs on the model you choose, and keeps the answers (see [Command line](command-line.md#compare-two-prompts-on-a-model)). The app itself sends nothing. To pick the better answers (W-139):

1. On the **A/B testing** page, open the comparison under **Comparisons**.
2. For each input, read both answers and click **Answer 1 is better**, **Answer 2 is better** or **No difference**. The page does not say which prompt wrote which answer.
3. After the last pick, the page names the prompts and says whether one is better or the result could be chance.

You can stop and go on later, and change a pick until the last one is made. After that the picks are fixed, because you know who wrote what. The answers are in the library, which is not encrypted, until you click **Delete comparison**. They are in its [backups](settings.md) but not in an [export](export-and-import.md).

---

[← Settings](settings.md) · [Manual home](README.md) · [Not covered in this manual →](not-covered.md)
