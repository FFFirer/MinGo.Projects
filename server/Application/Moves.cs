using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MinGo.Projects.Domain;

namespace MinGo.Projects.Application;

public record MoveRequest(Guid FieldId, Guid? ChoiceId, Guid? AfterId, Guid? BeforeId, long? Version = null);
