# Sid Agarwal

I work on search and retrieval for Microsoft 365 Copilot. I built **[Lab OS](https://agarwal-labs.com/?view=os)** so you can try my projects and read the experiment notes side by side in your browser.

[Search the portfolio](https://agarwal-labs.com/?view=search) · [Read the journal](https://agarwal-labs.com/?view=journal) · [Run a transformer](https://agarwal-labs.com/?view=forward) · [Explore the Factory](https://agarwal-labs.com/factory)

## Experiments to explore

- **Search & RAG** — I explore BM25 keyword matching, semantic search with embeddings, and reranking in [arXiv Search](https://arxiv.agarwal-labs.com/) for papers, [NVDocs RAG](https://github.com/sidagarwal-labs/NVDocs_RAG) for documents and [HireMe.AI](https://github.com/sidagarwal-labs/HireMe-AI) for jobs.
- **LLM benchmarks & decision quality** — [Fourteen Nights](https://github.com/sidagarwal-labs/fourteen-nights) tests whether models can fix scheduling errors without introducing new ones. In [34 matched games](https://github.com/sidagarwal-labs/fourteen-nights/blob/9e6ced9855b71a2451ebdec36dfbf1c9854348d9/results/README.md), leaving the schedule unchanged protected more simulated bookings than any of six small models.
- **Training efficiency** — In [Looped Transformers](https://github.com/sidagarwal-labs/looped-compute-budget), I test when reusing layers beats taking more training steps. On four-digit addition, [one pass won](https://github.com/sidagarwal-labs/looped-compute-budget/blob/main/docs/experiment-7.md) at a lower compute budget. With four times the compute, [three passes won](https://github.com/sidagarwal-labs/looped-compute-budget/blob/main/docs/experiment-8.md).
- **Robotics & diagnostics** — The battery gauge on my [robot vacuum](https://agarwal-labs.com/writing/reviving-a-robot-vacuum) stayed at 17%, even on the dock. I built a local TypeScript controller, simulator and dashboard to investigate.

## Software Factory

My [December 2026 shipping log](https://agarwal-labs.com/factory#factory-story) documents **19 improvements from 21 merged pull requests**. The Factory automatically [made the Browse projects button easier to read](https://github.com/sidagarwal-labs/portfolio/pull/253). I supervised the [three-floor Factory redesign](https://github.com/sidagarwal-labs/portfolio/pull/263).

For automated fixes on this site, one AI agent writes the change and another writes a test that fails without it. Neither can approve or merge the change.

```mermaid
flowchart TD
    accTitle: How an automated Portfolio fix reaches the live site
    accDescr: Independent code and tests go through review, CI and release checks. Blocked work stops for revision.
    A[Visitor problem] --> B[Build a fix]
    A --> C[Write a test]
    B --> D[Review, CI and release checks]
    C --> D
    D -->|Pass| E[Merge and verify]
    D -->|Blocked| F[Revise or hold]
```

**Open source works differently.** I submit changes myself and maintainers decide what merges. My [Sentence Transformers fix](https://github.com/huggingface/sentence-transformers/pull/4792) stopped a training example from treating contradictions as positive pairs.

## Run locally

From the repository root with Node.js 20:

```sh
npm ci --legacy-peer-deps
npm run dev
```

[Portfolio guide](docs/portfolio-guide.md) · [Testing](docs/portfolio-guide.md#verification) · [Factory operations](docs/software-factory.md) · [Design and engineering](docs/design-engineering.md)
