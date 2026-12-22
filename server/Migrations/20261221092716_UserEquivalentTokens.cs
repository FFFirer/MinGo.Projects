using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MinGo.Projects.Migrations
{
    /// <inheritdoc />
    public partial class UserEquivalentTokens : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_ToolTokens_Projects_ProjectId",
                table: "ToolTokens");

            migrationBuilder.DropIndex(
                name: "IX_ToolTokens_ProjectId",
                table: "ToolTokens");

            migrationBuilder.DropColumn(
                name: "ProjectId",
                table: "ToolTokens");

            migrationBuilder.DropColumn(
                name: "Scope",
                table: "ToolTokens");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ProjectId",
                table: "ToolTokens",
                type: "TEXT",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"));

            migrationBuilder.AddColumn<string>(
                name: "Scope",
                table: "ToolTokens",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.CreateIndex(
                name: "IX_ToolTokens_ProjectId",
                table: "ToolTokens",
                column: "ProjectId");

            migrationBuilder.AddForeignKey(
                name: "FK_ToolTokens_Projects_ProjectId",
                table: "ToolTokens",
                column: "ProjectId",
                principalTable: "Projects",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
