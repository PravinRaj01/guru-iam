// The way into the daily check-in from the Recovery tab, saying whether
// today's is done.
import { useQuery } from "@tanstack/react-query";
import { startOfDay } from "date-fns";
import { router } from "expo-router";

import { listCheckIns } from "@guru/shared/api/recoveryService";
import { dayKey } from "@guru/shared/logic/dates";

import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { useLanguage } from "@/providers/language-provider";

import { TODAY_KEYS } from "../today/use-today";

export function CheckInRow() {
  const { t } = useLanguage();
  const today = startOfDay(new Date());
  const checkIns = useQuery({
    queryKey: [...TODAY_KEYS.checkIns, "today", dayKey(today)],
    queryFn: () => listCheckIns({ since: today.toISOString(), limit: 1 }),
  });
  const done = (checkIns.data?.length ?? 0) > 0;
  return (
    <Card
      title={t("mobile.recovery.checkInTitle")}
      hint={t(done ? "mobile.recovery.checkInDone" : "mobile.recovery.checkInDue")}
    >
      <Button
        variant={done ? "outline" : "primary"}
        label={t(done ? "mobile.recovery.checkInAgain" : "dashboard.plan.checkIn")}
        onPress={() => router.push("/check-in")}
      />
    </Card>
  );
}
