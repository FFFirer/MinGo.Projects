using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MinGo.Projects.Migrations
{
    /// <inheritdoc />
    public partial class DataCore : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Items_ProjectId",
                table: "Items");

            migrationBuilder.AddColumn<DateTime>(
                name: "ArchivedAt",
                table: "Projects",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Description",
                table: "Projects",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Body",
                table: "Items",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<bool>(
                name: "IsArchived",
                table: "Items",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "Number",
                table: "Items",
                type: "INTEGER",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "Rank",
                table: "Items",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<long>(
                name: "Version",
                table: "Items",
                type: "INTEGER",
                nullable: false,
                defaultValue: 1L);

            migrationBuilder.AlterColumn<Guid>(
                name: "ChoiceId",
                table: "FieldValue",
                type: "TEXT",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "TEXT");

            migrationBuilder.AddColumn<DateOnly>(
                name: "Date",
                table: "FieldValue",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Flag",
                table: "FieldValue",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "Numeric",
                table: "FieldValue",
                type: "REAL",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Text",
                table: "FieldValue",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DefaultJson",
                table: "Fields",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Disabled",
                table: "Fields",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "Position",
                table: "Fields",
                type: "INTEGER",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "Type",
                table: "Fields",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Color",
                table: "Choice",
                type: "TEXT",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "SelectedChoice",
                columns: table => new
                {
                    WorkItemId = table.Column<Guid>(type: "TEXT", nullable: false),
                    FieldId = table.Column<Guid>(type: "TEXT", nullable: false),
                    ChoiceId = table.Column<Guid>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SelectedChoice", x => new { x.WorkItemId, x.FieldId, x.ChoiceId });
                    table.ForeignKey(
                        name: "FK_SelectedChoice_Choice_FieldId_ChoiceId",
                        columns: x => new { x.FieldId, x.ChoiceId },
                        principalTable: "Choice",
                        principalColumns: new[] { "FieldId", "Id" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_SelectedChoice_FieldValue_WorkItemId_FieldId",
                        columns: x => new { x.WorkItemId, x.FieldId },
                        principalTable: "FieldValue",
                        principalColumns: new[] { "WorkItemId", "FieldId" },
                        onDelete: ReferentialAction.Cascade);
                });

            // Preserve the prototype's creation order, including timestamp ties.
            migrationBuilder.Sql("""
                WITH numbered AS MATERIALIZED (
                  SELECT Id, row_number() OVER (PARTITION BY ProjectId ORDER BY CreatedAt, Id) AS n FROM Items
                )
                UPDATE Items SET Number = numbered.n, Rank = printf('%012d', numbered.n)
                FROM numbered WHERE numbered.Id = Items.Id;
                UPDATE Fields SET Type = 'SingleSelect',
                    DefaultJson = (SELECT json_quote(lower(Id)) FROM Choice
                                   WHERE FieldId = Fields.Id ORDER BY Position, Id LIMIT 1)
                WHERE Key = 'status';
                """);
            migrationBuilder.CreateIndex(
                name: "IX_Items_ProjectId_IsArchived_Rank_Id",
                table: "Items",
                columns: new[] { "ProjectId", "IsArchived", "Rank", "Id" });

            migrationBuilder.CreateIndex(
                name: "IX_Items_ProjectId_Number",
                table: "Items",
                columns: new[] { "ProjectId", "Number" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_SelectedChoice_FieldId_ChoiceId",
                table: "SelectedChoice",
                columns: new[] { "FieldId", "ChoiceId" });

            migrationBuilder.AddForeignKey(
                name: "FK_FieldValue_Fields_FieldId",
                table: "FieldValue",
                column: "FieldId",
                principalTable: "Fields",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_FieldValue_Fields_FieldId",
                table: "FieldValue");

            migrationBuilder.DropTable(
                name: "SelectedChoice");

            migrationBuilder.DropIndex(
                name: "IX_Items_ProjectId_IsArchived_Rank_Id",
                table: "Items");

            migrationBuilder.DropIndex(
                name: "IX_Items_ProjectId_Number",
                table: "Items");

            migrationBuilder.DropColumn(
                name: "ArchivedAt",
                table: "Projects");

            migrationBuilder.DropColumn(
                name: "Description",
                table: "Projects");

            migrationBuilder.DropColumn(
                name: "Body",
                table: "Items");

            migrationBuilder.DropColumn(
                name: "IsArchived",
                table: "Items");

            migrationBuilder.DropColumn(
                name: "Number",
                table: "Items");

            migrationBuilder.DropColumn(
                name: "Rank",
                table: "Items");

            migrationBuilder.DropColumn(
                name: "Version",
                table: "Items");

            migrationBuilder.DropColumn(
                name: "Date",
                table: "FieldValue");

            migrationBuilder.DropColumn(
                name: "Flag",
                table: "FieldValue");

            migrationBuilder.DropColumn(
                name: "Numeric",
                table: "FieldValue");

            migrationBuilder.DropColumn(
                name: "Text",
                table: "FieldValue");

            migrationBuilder.DropColumn(
                name: "DefaultJson",
                table: "Fields");

            migrationBuilder.DropColumn(
                name: "Disabled",
                table: "Fields");

            migrationBuilder.DropColumn(
                name: "Position",
                table: "Fields");

            migrationBuilder.DropColumn(
                name: "Type",
                table: "Fields");

            migrationBuilder.DropColumn(
                name: "Color",
                table: "Choice");

            migrationBuilder.AlterColumn<Guid>(
                name: "ChoiceId",
                table: "FieldValue",
                type: "TEXT",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"),
                oldClrType: typeof(Guid),
                oldType: "TEXT",
                oldNullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Items_ProjectId",
                table: "Items",
                column: "ProjectId");
        }
    }
}

