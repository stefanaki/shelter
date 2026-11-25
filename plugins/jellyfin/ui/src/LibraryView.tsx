// A library: its count, sort, order and unwatched filter on one bar, over a grid that pages as
// the person scrolls. The bar changes the place in place, so Back leaves the library.
import {
  MediaGrid,
  useMediaBrowse,
  type ArtShape,
  type MediaList,
} from "@shelter/media";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  formatNumber,
  IconButton,
  PageHeader,
  Skeleton,
  Stack,
  Toggle,
  useLocale,
  usePageRoute,
} from "@shelter/sdk";
import {
  ArrowsDownUpIcon,
  CaretDownIcon,
  EyeSlashIcon,
  FilmStripIcon,
  SortAscendingIcon,
} from "@phosphor-icons/react";
import { useT, type Translate } from "./i18n";
import {
  libraryPlace,
  orderOf,
  SORTS,
  useOpen,
  type LibraryOrder,
} from "./nav";
import { marks } from "./WatchedMarks";

export function LibraryView({
  source,
  library,
  order: parts,
}: {
  source: string;
  library: string;
  order: readonly string[];
}) {
  const route = usePageRoute();
  const order = orderOf(parts);
  const list = useMediaBrowse(source, library, order);
  return (
    <Stack gap={4}>
      <LibraryBar
        list={list}
        order={order}
        onOrder={(next) =>
          route.replace(libraryPlace(library, { ...order, ...next }))
        }
      />
      <Items list={list} />
    </Stack>
  );
}

function LibraryBar({
  list,
  order,
  onOrder,
}: {
  list: MediaList;
  order: LibraryOrder;
  onOrder(next: Partial<LibraryOrder>): void;
}) {
  const t = useT();
  const sortName = t(`jf.sort.${order.sort}`);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
        <Count list={list} />
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            aria-label={t("jf.sort", { sort: sortName })}
          >
            <SortAscendingIcon aria-hidden />
            <span className="hidden sm:inline">{sortName}</span>
            <CaretDownIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup
            value={order.sort}
            onValueChange={(id) => {
              const sort = SORTS.find((s) => s === id);
              if (sort && sort !== order.sort) onOrder({ sort });
            }}
          >
            {SORTS.map((s) => (
              <DropdownMenuRadioItem key={s} value={s}>
                {t(`jf.sort.${s}`)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <IconButton
        icon={ArrowsDownUpIcon}
        label={t("jf.reverse")}
        pressed={order.reverse}
        onClick={() => onOrder({ reverse: !order.reverse })}
      />
      <Toggle
        variant="outline"
        size="sm"
        pressed={order.unwatched}
        onPressedChange={(unwatched) => onOrder({ unwatched })}
      >
        <EyeSlashIcon aria-hidden />
        {t("jf.unwatched")}
      </Toggle>
    </div>
  );
}

/** "1,432 films": the whole list's length, named by what the library holds. */
function Count({ list }: { list: MediaList }) {
  const t = useT();
  const locale = useLocale();
  if (list.loading && list.items.length === 0)
    return <Skeleton className="h-4 w-24" />;
  const count = list.total ?? list.items.length;
  return countOf(t, list.items[0]?.kind, count, formatNumber(count, locale));
}

function countOf(
  t: Translate,
  kind: string | undefined,
  count: number,
  shown: string,
): string {
  const one = count === 1;
  if (kind === "movie")
    return t(one ? "jf.count.film" : "jf.count.films", { count: shown });
  if (kind === "series")
    return t(one ? "jf.count.show" : "jf.count.shows", { count: shown });
  return t(one ? "jf.count.item" : "jf.count.items", { count: shown });
}

/** A folder or a shelf, browsed whole: Home's "See all", a collection's. */
export function BrowseView({ source, node }: { source: string; node: string }) {
  const t = useT();
  const list = useMediaBrowse(source, node);
  const title = list.title ?? "";
  const item = node.includes(":item:") ? ["item", node] : null;
  return (
    <Stack gap={4}>
      <PageHeader
        title={title}
        // A collection's contents sit under the collection, a shelf's under Home.
        crumbs={
          item
            ? [
                { label: title, path: item },
                { label: t("jf.all"), path: ["browse", node] },
              ]
            : [
                { label: t("jf.home"), path: [] },
                { label: title, path: ["browse", node] },
              ]
        }
        back={item ?? []}
      />
      <Items list={list} />
    </Stack>
  );
}

/** A list as a grid that pages as it scrolls, with its count; `shape` is the skeletons' until
 * the first items choose it. */
export function Items({
  list,
  none,
  shape = "poster",
}: {
  list: MediaList;
  none?: string;
  shape?: ArtShape;
}) {
  const t = useT();
  const open = useOpen();
  if (list.error && list.items.length === 0)
    return <ErrorState message={list.error} onRetry={list.reload} />;
  if (!list.loading && list.items.length === 0)
    return <EmptyState icon={FilmStripIcon} title={none ?? t("jf.empty")} />;
  return (
    <Stack gap={4}>
      <MediaGrid
        items={list.items}
        shape={list.items.length > 0 ? undefined : shape}
        onSelect={open}
        overlay={marks}
        more={list.more}
        loading={list.loading}
        total={list.total}
      />
      {list.error && <ErrorState message={list.error} onRetry={list.reload} />}
    </Stack>
  );
}
