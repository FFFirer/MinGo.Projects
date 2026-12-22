import { AdminPage, SystemSettingsPage } from "./AdminPage"
import { render } from "@solidjs/web"
import { createRouter } from "@solidjs/router"
import "./style.css"
import { HomePage, NotFoundPage, ProjectRedirectPage, WorkspacePage } from "./App"
import { AuthGate } from "./Auth"
import { PersonalSettingsPage } from "./PersonalSettings"
import { ProjectSettingsPage } from "./ProjectSettings"
import { ToastHost } from "./ui"

const Router = createRouter({
  routes: [
    { path: "/", component: HomePage },
    { path: "/projects/:projectId", component: ProjectRedirectPage },
    { path: "/projects/:projectId/views/:viewId/:itemId?", component: WorkspacePage },
    { path: "/projects/:projectId/settings/:section?", component: ProjectSettingsPage },
    { path: "/settings/personal/:section?", component: PersonalSettingsPage },
    { path: "/settings/system/:section?", component: SystemSettingsPage },
    { path: "/admin/:projectId?", component: AdminPage },
    { path: "*404", component: NotFoundPage }
  ]
})

render(() => <Router>
  {props => <AuthGate><ToastHost />{props.children}</AuthGate>}
</Router>, document.getElementById("root")!)
