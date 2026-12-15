import { Route, Routes } from "react-router";
import { Layout } from "@/components/Layout";
import { DashboardPage } from "@/pages/DashboardPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { ReviewsPage } from "@/pages/ReviewsPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { StatisticsPage } from "@/pages/StatisticsPage";
import { StudyPage } from "@/pages/StudyPage";
import { TestPage } from "@/pages/TestPage";
import { TestSetupPage } from "@/pages/TestSetupPage";
import { WordsPage } from "@/pages/WordsPage";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="study" element={<StudyPage />} />
        <Route path="tests" element={<TestSetupPage />} />
        <Route path="tests/:id" element={<TestPage />} />
        <Route path="reviews" element={<ReviewsPage />} />
        <Route path="words" element={<WordsPage />} />
        <Route path="stats" element={<StatisticsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
