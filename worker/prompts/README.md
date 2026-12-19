# worker/prompts

Version-controlled instructions for the language model (SDS Table 43, DD-07).

- `analysis_v2.md` (in use): the meeting analysis (B-04): summary, decisions, risks and
  action items. Its version, `analysis-v2`, is saved with every result (FR-MA-10). The JSON
  schema of the answer is the pydantic model `AnalysisOutput` in `pipeline/analysis.py`.
  Compared with v1 it asks for `named_person` as spelled in the speaker names, in Latin
  letters and without a title or role, so a name said in Urdu can be matched.
- `analysis_v1.md`: the first version, kept because earlier results name it.

To change a prompt, add a new file (`analysis_v2.md`) and update `PROMPT_FILE` and
`PROMPT_VERSION` in `pipeline/analysis.py`, so old results still name the prompt they used.
