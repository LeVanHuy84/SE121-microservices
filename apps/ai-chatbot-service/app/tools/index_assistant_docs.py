import argparse
import asyncio
import logging
import sys

from app.modules.chatbot.services.rag_engine import rag_document_service


def _configure_logging() -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    for name in ("uvicorn.error", "app"):
        log = logging.getLogger(name)
        log.setLevel(logging.INFO)
        if not log.handlers:
            log.addHandler(handler)


async def main():
    _configure_logging()
    parser = argparse.ArgumentParser(
        description="Index assistant markdown documents into Elasticsearch"
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Force reindex even if docs signature has not changed",
    )
    parser.add_argument(
        "--files",
        nargs="+",
        default=None,
        help="Re-index only specific markdown filenames or doc_ids (e.g. --files guide-chat.md guide-group-social.md)",
    )
    args = parser.parse_args()
    result = await rag_document_service.index_assistant_docs(
        force_reindex=args.force,
        file_filters=args.files,
    )
    print(result, flush=True)


if __name__ == "__main__":
    asyncio.run(main())
