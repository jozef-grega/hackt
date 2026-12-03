import { Link } from "react-router"
import { PageHeader } from "@/components/PageHeader"

export default function NotFound() {
  return (
    <PageHeader
      title="Page not found"
      description={<>This address doesn't match a page. <Link to="/" className="text-brass underline-offset-4 hover:underline">Go to the dashboard</Link></>}
    />
  )
}
