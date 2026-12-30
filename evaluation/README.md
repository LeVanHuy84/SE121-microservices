# Evaluation & Machine Learning Modules

## Overview

Comprehensive machine learning evaluation frameworks, dataset pipelines, model benchmarks, and ONNX export routines powering the AI, moderation, and recommendation capabilities of **SE121-microservices**.

### Artifact Storage Policy (GitHub vs. Hugging Face)

To keep the Git repository lightweight and clean while remaining reproducible:
- **GitHub (tracked):** Evaluation scripts, notebooks, `results/` reports/metrics, and lightweight gold-standard JSON datasets (`chatbot/data/*.json`, `image-emotion/data/*gold*.json`).
- **Hugging Face Hub (external):** Trained model weights (ONNX/Safetensors) and heavy/sensitive raw media datasets (`music/data/`, `image-moderation/data/`, `emotion/data/`, `moderation/data/`).

---

## Module & Artifact Registry

| Module | Task | Model / Pipeline | Dataset Location | Results & Reports |
| :--- | :--- | :--- | :--- | :--- |
| [**emotion**](./emotion/README.md) | Text Emotion (7-class PhoBERT) | [`huyleit/phobert-emotion-social`](https://huggingface.co/huyleit/phobert-emotion-social) | [`huyleit/vietnamese-social-emotion`](https://huggingface.co/datasets/huyleit/vietnamese-social-emotion) (`emotion/data/` gitignored) | [`emotion/results/`](./emotion/results/) |
| [**moderation**](./moderation/pipeline/README.md) | Text Moderation & Crisis (4-class PhoBERT) | [`huyleit/phobert-vi-moderation-v1.1`](https://huggingface.co/huyleit/phobert-vi-moderation-v1.1) | [`huyleit/vietnamese-social-moderation`](https://huggingface.co/datasets/huyleit/vietnamese-social-moderation) (`moderation/data*/` gitignored) | [`moderation/results/`](./moderation/results/) |
| [**long_text**](./long_text/results/long_text_methodology_and_theoretical_analysis.md) | Long-Text Chunking Benchmark | PhoBERT Chunking Pipeline | [`long_text/pipeline/`](./long_text/pipeline/) | [`long_text/results/`](./long_text/results/) |
| [**image-emotion**](./image-emotion/README.md) | Multimodal Image-Text Emotion (VLM) | Groq / Gemini VLM + Human-in-the-loop | Gold JSONs in Git; images at [GitHub Release `benchmark-v1.0`](https://github.com/LeVanHuy84/SE121-microservices/releases/tag/benchmark-v1.0) | [`image-emotion/results/`](./image-emotion/results/) |
| [**image-moderation**](./image-moderation/README.md) | Multimodal Image Moderation (VLM) | `VLMAnalyzer` + `map_vlm_moderation` | Local / Submission Drive (`image-moderation/data/` gitignored) | [`image-moderation/results/`](./image-moderation/results/) |
| [**music**](./music/README.md) | Music Emotion Regression (Valence/Arousal) | [`huyleit/mert-v1-95m-music-emotion-int8`](https://huggingface.co/huyleit/mert-v1-95m-music-emotion-int8) | Local / Submission Drive (`music/data/` gitignored) | [`music/results/`](./music/results/) |
| [**chatbot**](./chatbot/README.md) | RAG Mental Health Chatbot (LLM-as-a-Judge) | LangChain + Groq + Elasticsearch RAG | [`chatbot/data/`](./chatbot/data/) (Golden JSONs in Git) | [`chatbot/results/`](./chatbot/results/) |

---

## Directory Structure

```text
evaluation/
├── README.md                  # Central evaluation registry (this file)
├── hf_dataset_sync.py         # CLI helper to upload/download heavy/private datasets on Hugging Face
├── requirements.txt           # Shared Python dependencies for evaluation scripts
├── emotion/                   # PhoBERT Emotion (7 classes): pipelines, training versions, benchmarks
├── moderation/                # PhoBERT Moderation (4 classes): augmentation, training, benchmarks
├── long_text/                 # Long-text chunking evaluation & methodology reports
├── image-emotion/             # Multimodal VLM emotion benchmark, gold sets & human review UI
├── image-moderation/          # Multimodal VLM content moderation benchmark & probe scripts
├── music/                     # MERT-v1-95M audio emotion extraction, Colab training & benchmarks
├── chatbot/                   # RAG mental health chatbot benchmark (LLM-as-a-Judge & human review)
└── weights/                   # Local model checkpoints & ONNX exports (gitignored)
```

---

## Syncing Heavy / Private Datasets with Hugging Face

Use [`hf_dataset_sync.py`](./hf_dataset_sync.py) (requires `huggingface_hub` and `HF_TOKEN` or `huggingface-cli login`) to publish or restore gitignored datasets:

```powershell
# Upload a dataset folder to a private Hugging Face Dataset repo
python evaluation/hf_dataset_sync.py upload --module music --repo-id huyleit/se121-music-emotion-benchmark

# Upload sensitive image moderation dataset (private by default)
python evaluation/hf_dataset_sync.py upload --module image-moderation --repo-id huyleit/se121-image-moderation-benchmark

# Download/restore a dataset locally
python evaluation/hf_dataset_sync.py download --module music --repo-id huyleit/se121-music-emotion-benchmark
```
