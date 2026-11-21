// The forecast on the TV's idle screen, below the clock: now and its details, then the next
// hours beside the next days.
import { Grid, Inline, Stack, stateOf, Text, type EntityOut } from "@shelter/sdk";
import { Days, Facts, Hours, Now } from "./Forecast";
import { useT } from "./i18n";
import type { Forecast } from "./types.gen";

const HOURS = 8;

export function IdleForecast({ entity }: { entity: EntityOut }) {
  const t = useT();
  const w = stateOf<Forecast>(entity);
  if (!w) return null;
  return (
    <Stack gap={6}>
      <Inline justify="between" align="end" gap={6} wrap>
        <Stack gap={2}>
          <Text role="title">{w.location}</Text>
          <Now w={w} t={t} />
        </Stack>
        <Facts w={w} t={t} />
      </Inline>
      <Grid columns={2} gap={6}>
        <Hours w={w} t={t} count={HOURS} />
        <Days w={w} t={t} />
      </Grid>
    </Stack>
  );
}
