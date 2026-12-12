import { CalendarCheck } from "lucide-react";
import type { Bootstrap } from "../../hub-api.js";
import { SetupCard } from "./setup-card.js";

export function BusinessDayCard({ bootstrap }: { bootstrap: Bootstrap }) {
  return (
    <SetupCard
      title="Business day"
      showHeading
      done
      icon={<CalendarCheck size={20} />}
      summary={`${bootstrap.currentBusinessDay.business_date} · rolls over at 6:00 AM IST`}
    >
      <div className="business-day-summary">
        <div>
          <span>Current business date</span>
          <strong>{bootstrap.currentBusinessDay.business_date}</strong>
        </div>
        <div>
          <span>Automatic rollover</span>
          <strong>6:00 AM IST</strong>
        </div>
        <p>Orders and bills between midnight and 6 AM appear in the previous day’s reports.</p>
      </div>
    </SetupCard>
  );
}
