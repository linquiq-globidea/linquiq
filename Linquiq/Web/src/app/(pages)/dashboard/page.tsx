import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Dashboard } from "./client";

export default async function DashboardPage() {
    if (process.env.NEXT_PUBLIC_E2E_TESTING !== "true") {
        const { userId } = await auth();
        if (!userId) {
            redirect("/");
        }
    }

    return (
        <Dashboard />
    );
}