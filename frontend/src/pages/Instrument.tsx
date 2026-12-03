import { useParams } from "react-router"
import { PageHeader } from "@/components/PageHeader"
import { useInstrument } from "@/hooks/queries"

// Placeholder: built in Task 17.
export default function Instrument() {
  const id = Number(useParams().id)
  const { data } = useInstrument(id)
  return (
    <PageHeader
      title={data ? data.name : "Instrument"}
      description={data ? `${data.symbol} on ${data.exchange}, quoted in ${data.currency}` : undefined}
    />
  )
}
