using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MinGo.Projects.Migrations
{
    /// <inheritdoc />
    public partial class AccountAdministration : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsAdmin",
                table: "Users",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            // Setup inserted the first account before any other accounts could be created.
            migrationBuilder.Sql("UPDATE Users SET IsAdmin = 1 WHERE rowid = (SELECT MIN(rowid) FROM Users)");

            // Repair defaults left behind by member removals before this upgrade.
            migrationBuilder.Sql("""
                UPDATE Fields
                SET DefaultJson = (
                    SELECT NULLIF(json_group_array(entry.value), '[]')
                    FROM json_each(Fields.DefaultJson) AS entry
                    WHERE EXISTS (
                        SELECT 1 FROM ProjectMembers AS member
                        WHERE member.ProjectId = Fields.ProjectId
                          AND member.UserId = upper(entry.value)
                    )
                )
                WHERE Type = 'User' AND DefaultJson IS NOT NULL
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "IsAdmin",
                table: "Users");
        }
    }
}
