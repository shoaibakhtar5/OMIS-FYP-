# worker/prompts

Version-controlled instructions for the language model (SDS Table 43, DD-07).

- `analysis_v1.md`: the meeting analysis (B-04): summary, decisions, risks and action items.
  Its version, `analysis-v1`, is saved with every result (FR-MA-10). The JSON schema of the
  answer is the pydantic model `AnalysisOutput` in `pipeline/analysis.py`.

To change a prompt, add a new file (`analysis_v2.md`) and update `PROMPT_FILE` and
`PROMPT_VERSION` in `pipeline/analysis.py`, so old results still name the prompt they used.
