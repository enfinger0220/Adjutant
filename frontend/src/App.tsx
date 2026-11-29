import { Route, Routes } from "react-router-dom";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import AppShell from "@/components/AppShell";
import Home from "@/pages/Home";
import Builder from "@/pages/Builder";
import Editor from "@/pages/Editor";
import Decision from "@/pages/Decision";
import InfoPaperPage from "@/pages/InfoPaper";
import PointPaperPage from "@/pages/PointPaper";
import { AwardsHub, AwardWriter } from "@/pages/Awards";
import AwardTracker from "@/pages/Tracker";
import Bulk from "@/pages/Bulk";
import { Documents, Templates } from "@/pages/Workspace";
import { Assistant, Library } from "@/pages/Tools";
import RedPenPage from "@/pages/RedPen";
import { Admin, AuthPage, Legal, Membership, MembershipSuccess, Settings, Status } from "@/pages/Account";

export default function App() {
  return (
    <ClerkAuthProvider>
      <AppShell>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/create" element={<Builder />} />
          <Route path="/editor" element={<Editor />} />
          <Route path="/editor/:id" element={<Editor />} />
          <Route path="/decision" element={<Decision />} />
          <Route path="/decision/:id" element={<Decision />} />
          <Route path="/info-paper" element={<InfoPaperPage />} />
          <Route path="/info-paper/:id" element={<InfoPaperPage />} />
          <Route path="/point-paper" element={<PointPaperPage />} />
          <Route path="/point-paper/:id" element={<PointPaperPage />} />
          <Route path="/awards" element={<AwardsHub />} />
          <Route path="/awards/new" element={<AwardWriter />} />
          <Route path="/awards/tracker" element={<AwardTracker />} />
          <Route path="/awards/:id" element={<AwardWriter />} />
          <Route path="/bulk" element={<Bulk />} />
          <Route path="/documents" element={<Documents />} />
          <Route path="/templates" element={<Templates />} />
          <Route path="/assistant" element={<Assistant />} />
          <Route path="/inspector" element={<RedPenPage />} />
          <Route path="/library" element={<Library />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/membership" element={<Membership />} />
          <Route path="/membership/success" element={<MembershipSuccess />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/status" element={<Status />} />
          <Route path="/legal/:page" element={<Legal />} />
          <Route path="/sign-in/*" element={<AuthPage mode="in" />} />
          <Route path="/sign-up/*" element={<AuthPage mode="up" />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </AppShell>
    </ClerkAuthProvider>
  );
}
