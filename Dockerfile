# Build the SolidJS frontend with the locked pnpm dependency graph.
FROM node:24-bookworm-slim AS web-build
WORKDIR /src
RUN corepack enable && corepack prepare pnpm@11.9.0 --activate
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm build && test -s dist/index.html

# Build and publish the ASP.NET Core API.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api-build
WORKDIR /src
COPY server/Projects.csproj server/
RUN dotnet restore server/Projects.csproj
COPY server/ server/
RUN dotnet publish server/Projects.csproj -c Release -o /app/publish --no-restore
COPY --from=web-build /src/dist /app/publish/wwwroot

# Single runtime image: same-origin static UI, API, migration and backup CLI.
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=api-build /app/publish ./
ENV ASPNETCORE_URLS=http://+:8080 \
    ASPNETCORE_ENVIRONMENT=Production \
    DOTNET_ENVIRONMENT=Production
EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["dotnet", "Projects.dll"]
