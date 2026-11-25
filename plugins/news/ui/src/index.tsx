import type { PluginUi } from "@shelter/sdk";
import { NewspaperIcon } from "@phosphor-icons/react";
import { FeedCard } from "./FeedCard";
import { FeedDetail } from "./FeedDetail";
import { NewsPage } from "./NewsPage";

export default {
  entities: {
    "news.feed": {
      sizes: { min: [2, 2], default: [4, 4], max: [8, 8] },
      icon: () => NewspaperIcon,
      card: FeedCard,
      detail: FeedDetail,
      detailSize: "fixed",
    },
  },
  pages: [{ id: "news", view: NewsPage }],
} satisfies PluginUi;
