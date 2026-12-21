import { AdminPage } from "./AdminPage"
import { render } from "@solidjs/web"
import { createRouter } from "@solidjs/router"
import "./style.css"
import { HomePage, NotFoundPage, ProjectRedirectPage, WorkspacePage } from "./App"
import { AuthGate } from "./Auth"

const Router = createRouter({
  routes: [
    { path: "/admin/:projectId?", component: AdminPage },
    { path: "/", component: HomePage },
    { path: "/projects/:projectId", component: ProjectRedirectPage },
    { path: "/projects/:projectId/views/:viewId/:itemId?", component: WorkspacePage },
    { path: "*404", component: NotFoundPage }
  ]
})

render(() => <Router>{props => <AuthGate>{props.children}</AuthGate>}</Router>, document.getElementById("root")!)
