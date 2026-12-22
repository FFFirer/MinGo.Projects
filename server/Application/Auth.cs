using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public sealed class CurrentUser
{
    public Guid? UserId { get; set; }
    public string? Username { get; set; }
    public string? DisplayName { get; set; }
}

public record UserDto(Guid Id, string Username, string DisplayName);
public record SetupRequest(string Username, string DisplayName, string Password);
public record LoginRequest(string Username, string Password);
public record NewUserRequest(string Username, string DisplayName, string Password);
public record AuthStatus(bool Initialized, UserDto? User, bool IsAdmin);
public record AdminGroupDto(string Id, string Name);
public record AdminCapabilitiesDto(bool IsAdmin, AdminGroupDto[] Groups, UserDto Account);
public record MemberDto(Guid UserId, string Username, string DisplayName, string Role);
public record AddMemberRequest(string Username, string Role);
public record MemberPatch(string Role);

public static class Passwords
{
    const int Iterations = 100_000;
    public static (string Hash, string Salt) Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, 32);
        return (Convert.ToBase64String(hash), Convert.ToBase64String(salt));
    }
    public static bool Verify(string password, string hash, string salt)
    {
        try
        {
            var actual = Rfc2898DeriveBytes.Pbkdf2(password, Convert.FromBase64String(salt),
                Iterations, HashAlgorithmName.SHA256, 32);
            return CryptographicOperations.FixedTimeEquals(actual, Convert.FromBase64String(hash));
        }
        catch (FormatException) { return false; }
    }
}
