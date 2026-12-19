using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MinGo.Projects.Migrations
{
    /// <inheritdoc />
    public partial class P2Views : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Views",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "TEXT", nullable: false),
                    ProjectId = table.Column<Guid>(type: "TEXT", nullable: false),
                    Name = table.Column<string>(type: "TEXT", nullable: false),
                    ConfigJson = table.Column<string>(type: "TEXT", nullable: false),
                    IsDefault = table.Column<bool>(type: "INTEGER", nullable: false),
                    Position = table.Column<int>(type: "INTEGER", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Views", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Views_Projects_ProjectId",
                        column: x => x.ProjectId,
                        principalTable: "Projects",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Views_ProjectId_Name",
                table: "Views",
                columns: new[] { "ProjectId", "Name" },
                unique: true);

            migrationBuilder.Sql("""
                INSERT INTO "Views" ("Id", "ProjectId", "Name", "ConfigJson", "IsDefault", "Position", "CreatedAt")
                SELECT
                    lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
                    p."Id",
                    '表格',
                    json_object(
                        'schemaVersion', 1,
                        'layout', 'table',
                        'search', '',
                        'archived', json('false'),
                        'filter', NULL,
                        'sortBy', NULL,
                        'descending', json('false'),
                        'groupBy', NULL,
                        'columns', json(COALESCE((
                            SELECT json_group_array(json_object(
                                'fieldId', lower(f."Id"),
                                'width', CASE WHEN f."Key" = 'status' THEN 180 ELSE 160 END,
                                'visible', json('true')
                            ) ORDER BY f."Position", f."Id")
                            FROM "Fields" f WHERE f."ProjectId" = p."Id" AND f."Disabled" = 0
                        ), '[]')),
                        'cardFields', json('[]')
                    ),
                    1, 0, strftime('%Y-%m-%d %H:%M:%f', 'now')
                FROM "Projects" p;

                INSERT INTO "Views" ("Id", "ProjectId", "Name", "ConfigJson", "IsDefault", "Position", "CreatedAt")
                SELECT
                    lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
                    p."Id",
                    '看板',
                    json_object(
                        'schemaVersion', 1,
                        'layout', 'board',
                        'search', '',
                        'archived', json('false'),
                        'filter', NULL,
                        'sortBy', NULL,
                        'descending', json('false'),
                        'groupBy', (SELECT lower(f."Id") FROM "Fields" f WHERE f."ProjectId" = p."Id" AND f."Key" = 'status' LIMIT 1),
                        'columns', json(COALESCE((
                            SELECT json_group_array(json_object(
                                'fieldId', lower(f."Id"),
                                'width', CASE WHEN f."Key" = 'status' THEN 180 ELSE 160 END,
                                'visible', json('true')
                            ) ORDER BY f."Position", f."Id")
                            FROM "Fields" f WHERE f."ProjectId" = p."Id" AND f."Disabled" = 0
                        ), '[]')),
                        'cardFields', json(CASE WHEN EXISTS (
                            SELECT 1 FROM "Fields" f WHERE f."ProjectId" = p."Id" AND f."Key" = 'status'
                        ) THEN json_array((SELECT lower(f."Id") FROM "Fields" f WHERE f."ProjectId" = p."Id" AND f."Key" = 'status' LIMIT 1)) ELSE json('[]') END)
                    ),
                    1, 1, strftime('%Y-%m-%d %H:%M:%f', 'now')
                FROM "Projects" p;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Views");
        }
    }
}
